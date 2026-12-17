import { format, isValid, parse } from "date-fns";
import type {
  BookingCardStatus,
  BookingChecklistCard,
  BookingDocFile,
  BookingDocGroup,
  BookingMoneyLine,
  BookingPassengerChip,
  ChecklistStep,
  PickUpMethod,
  StepAction,
  ChecklistStepActionBody,
} from "@shared/booking-checklist";
import { londonDayKey } from "@/lib/london-day";
import { passengerCountLabel } from "./client-passengers";

/** The same caption under every step: it says only what the tick really changes (no message is ever sent). */
export const STEP_CAPTION = "Updates Customer Hub, Departures";

export const FILES_FOOTNOTE = 'Files marked "Client sees" show in the client\'s Customer Hub.';

export const UPLOAD_MAX_FILES = 10;
export const UPLOAD_MAX_BYTES = 10 * 1024 * 1024;

function parseYmd(value: string): Date | null {
  const d = parse(value.slice(0, 10), "yyyy-MM-dd", new Date());
  return isValid(d) ? d : null;
}

/** "Fri 5 Feb", or "Fri 5 Feb 2027" with the year. "" when the value is not a date. */
function dayText(ymd: string, withYear: boolean): string {
  const d = parseYmd(ymd);
  return d ? format(d, withYear ? "EEE d MMM yyyy" : "EEE d MMM") : "";
}

/** "Fri 5 Feb to Fri 12 Feb 2027"; one date when there is no return date or no nights; both years when they differ. */
export function bookingDatesText(travelDate: string, returnDate: string | null | undefined): string {
  if (!returnDate || returnDate.slice(0, 10) === travelDate.slice(0, 10)) return dayText(travelDate, true);
  const sameYear = travelDate.slice(0, 4) === returnDate.slice(0, 4);
  return `${dayText(travelDate, !sameYear)} to ${dayText(returnDate, true)}`;
}

/** "TUI · HEN4821": operator over reference, either may be missing. */
export function bookingKicker(card: Pick<BookingChecklistCard, "operatorName" | "reference">): string {
  return [card.operatorName?.trim().toUpperCase(), card.reference?.trim()].filter(Boolean).join(" · ");
}

/** "Paid" or "Balance due 12 Feb". Never a pound amount. */
export function moneyText(money: BookingMoneyLine): string {
  if (money.state === "paid") return "Paid";
  // A booking with no price has no balance to be due: say so, with no date.
  if (money.noPrice) return "No price set";
  const due = parseYmd(money.date);
  return due ? `Balance due ${format(due, "d MMM")}` : "Balance due";
}

export function daysToGoText(days: number | null): string {
  if (days === null || days <= 0) return "";
  return days === 1 ? "1 day to go" : `${days} days to go`;
}

/** The line under the title: dates, passengers, money, days to go. */
export function bookingHeaderLine(card: Pick<BookingChecklistCard, "travelDate" | "returnDate" | "passengerCount" | "money" | "daysToGo">): string {
  return [bookingDatesText(card.travelDate, card.returnDate), passengerCountLabel(card.passengerCount), moneyText(card.money), daysToGoText(card.daysToGo)]
    .filter(Boolean)
    .join(" · ");
}

export function progressText(doneCount: number): string {
  return `${doneCount} of 5`;
}

export const STATUS_LABEL: Record<BookingCardStatus, string> = {
  completed: "Completed",
  ready: "Ready to travel",
  travelled: "Travelled",
  upcoming: "Upcoming",
};

/** Pill colours from the design: green for completed and ready, grey for travelled, amber for upcoming. */
export const STATUS_PILL_CLASS: Record<BookingCardStatus, string> = {
  completed: "bg-[#D1FAE5] text-[#047857]",
  ready: "bg-[#D1FAE5] text-[#047857]",
  travelled: "bg-[#F1F4F8] text-[#4B5563]",
  upcoming: "bg-[#FEF3C7] text-[#92400E]",
};

export type StepDotState = "done" | "current" | "todo";

export function stepDotState(step: Pick<ChecklistStep, "done" | "isNext">): StepDotState {
  if (step.done) return "done";
  return step.isNext ? "current" : "todo";
}

/** Screen-reader text appended to the step label. */
export function stepStateText(state: StepDotState): string {
  return state === "done" ? ": done" : state === "current" ? ": next step" : ": not done yet";
}

export const STEP_DOT_CLASS: Record<StepDotState, string> = {
  done: "bg-[#F59E0B] text-[#111827]",
  current: "border-2 border-[#F59E0B] bg-white text-[#B45309]",
  todo: "bg-[#F1F4F8] text-[#4B5563]",
};

export const STEP_SUB_CLASS: Record<StepDotState, string> = {
  done: "text-[#047857]",
  current: "text-[#B45309]",
  todo: "text-[#4B5563]",
};

export const PICK_UP_BUTTONS: ReadonlyArray<{ method: PickUpMethod; label: string }> = [
  { method: "in_shop", label: "In shop" },
  { method: "emailed", label: "Emailed" },
  { method: "posted", label: "Posted" },
];

/** What was recorded for the tickets pick up, as staff read it. */
export function pickUpLabel(method: PickUpMethod | null | undefined): string {
  if (method === "in_shop") return "Collected in shop";
  if (method === "emailed") return "Emailed to client";
  if (method === "posted") return "Posted to client";
  return "Marked done, method not recorded";
}

export interface StepButton {
  /** Stable id for the test hook: the action, plus the method for the pick-up buttons. */
  id: string;
  label: string;
  primary: boolean;
  disabled: boolean;
  /** "goToDetails" is navigation, not a server call. */
  goToDetails: boolean;
  body: ChecklistStepActionBody | null;
}

function buttonsFor(action: StepAction): StepButton[] {
  const send = (id: string, label: string, primary: boolean, body: ChecklistStepActionBody, disabled = false): StepButton => ({ id, label, primary, disabled, goToDetails: false, body });
  switch (action.type) {
    case "goToDetails":
      return [{ id: "goToDetails", label: "Add details", primary: false, disabled: false, goToDetails: true, body: null }];
    case "markCheckedIn":
      return [send("markCheckedIn", "Mark checked in", true, { action: "markCheckedIn" })];
    case "undoCheckIn":
      return [send("undoCheckIn", "Undo", false, { action: "undoCheckIn" })];
    case "setPickUp":
      return PICK_UP_BUTTONS.map((b, i) => send(`setPickUp-${b.method}`, b.label, i === 0, { action: "setPickUp", method: b.method }));
    case "undoPickUp":
      return [send("undoPickUp", "Undo", false, { action: "undoPickUp" })];
    case "complete":
      return [send("complete", "Mark completed", true, { action: "complete" }, action.disabled)];
    case "reopen":
      return [send("reopen", "Reopen", false, { action: "reopen" })];
    case "undoManual":
      return [send("undoManual", "Undo", false, { action: "undoManual", step: action.step })];
  }
}

/** The buttons for a step: none when the page is read-only. */
export function stepButtons(step: Pick<ChecklistStep, "actions">, readOnly: boolean): StepButton[] {
  if (readOnly) return [];
  return step.actions.flatMap(buttonsFor);
}

export interface SectionState {
  text: string;
  complete: boolean;
}

/** "Uploaded" / "Not uploaded yet"; boarding passes "2 of 4 passengers" / "4 of 4, all in"; "other" counts its files. */
export function sectionState(group: Pick<BookingDocGroup, "section" | "needed"> & { files: ReadonlyArray<unknown> }): SectionState {
  const n = group.files.length;
  if (group.section === "other") return { text: n === 1 ? "1 file" : `${n} files`, complete: false };
  const need = Math.max(1, group.needed);
  const complete = n >= need;
  if (group.section === "boarding") return { text: complete ? `${n} of ${need}, all in` : `${n} of ${need} passengers`, complete };
  return { text: complete ? "Uploaded" : "Not uploaded yet", complete };
}

/** "248 KB", "1.4 MB": decimal units. "" when the size is not known. */
export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "";
  if (bytes < 1000) return `${Math.round(bytes)} B`;
  if (bytes < 1_000_000) return `${Math.max(1, Math.round(bytes / 1000))} KB`;
  const mb = bytes / 1_000_000;
  return `${mb >= 10 ? Math.round(mb) : Math.round(mb * 10) / 10} MB`;
}

/** "2 Nov" this year, "2 Nov 2025" otherwise, read as a London day. "" when unreadable. */
export function shortDate(iso: string, now: Date): string {
  const at = new Date(iso);
  if (Number.isNaN(at.getTime())) return "";
  const key = londonDayKey(at);
  const d = parseYmd(key);
  if (!d) return "";
  return key.slice(0, 4) === londonDayKey(now).slice(0, 4) ? format(d, "d MMM") : format(d, "d MMM yyyy");
}

/** "248 KB · 2 Nov". */
export function fileMeta(file: Pick<BookingDocFile, "sizeBytes" | "uploadedAt">, now: Date): string {
  return [formatBytes(file.sizeBytes), shortDate(file.uploadedAt, now)].filter(Boolean).join(" · ");
}

/** "Just now" for the last few minutes, else the date. */
export function historyWhen(iso: string, now: Date): string {
  const at = new Date(iso).getTime();
  if (Number.isFinite(at) && Math.abs(now.getTime() - at) < 5 * 60_000) return "Just now";
  return shortDate(iso, now);
}

export const VISIBILITY_ON = "Client sees";
export const VISIBILITY_OFF = "Team only";

export function visibilityText(clientVisible: boolean): string {
  return clientVisible ? VISIBILITY_ON : VISIBILITY_OFF;
}

/** The green banner text from the server's notices, or null when there is nothing to say. */
export function bannerText(notices: ReadonlyArray<string>): string | null {
  const text = notices.map((n) => n.trim()).filter(Boolean).join(" ");
  return text || null;
}

const ALLOWED_MIME = ["application/pdf", "image/jpeg", "image/png", "image/gif", "image/webp"];
const ALLOWED_EXT = [".pdf", ".jpg", ".jpeg", ".png", ".gif", ".webp"];

export interface UploadCandidate {
  name: string;
  size: number;
  type: string;
}

/**
 * Quick checks before sending, so an obvious mistake is named at once. The server still checks the type, the size
 * and the file's real content, and its message is shown when it refuses. Returns the first problem, or null.
 */
export function checkUploadFiles(files: ReadonlyArray<UploadCandidate>): string | null {
  if (files.length > UPLOAD_MAX_FILES) return `You can upload up to ${UPLOAD_MAX_FILES} files at a time.`;
  for (const f of files) {
    const lower = f.name.toLowerCase();
    const typeOk = ALLOWED_MIME.includes(f.type.toLowerCase()) || ALLOWED_EXT.some((e) => lower.endsWith(e));
    if (!typeOk) return `"${f.name}" can't be uploaded. Use a PDF, JPG, PNG, GIF or WebP file.`;
    if (f.size > UPLOAD_MAX_BYTES) return `"${f.name}" is larger than 10 MB.`;
    if (f.size === 0) return `"${f.name}" is empty.`;
  }
  return null;
}

/** The chip text: the name, plus a flag when the passport is not ready. */
export function chipLabel(chip: Pick<BookingPassengerChip, "name" | "ready" | "flag">): string {
  if (chip.ready) return chip.name;
  return `${chip.name} · ${chip.flag === "check" ? "check passport" : "passport missing"}`;
}

/** Ids of the passengers currently travelling, the picker's starting point. */
export function initialPick(chips: ReadonlyArray<Pick<BookingPassengerChip, "id" | "onBooking">>): string[] {
  return chips.filter((c) => c.onBooking).map((c) => c.id);
}

export function togglePick(selected: ReadonlyArray<string>, id: string): string[] {
  return selected.includes(id) ? selected.filter((s) => s !== id) : [...selected, id];
}

/** Save needs at least one traveller. */
export function canSavePick(selected: ReadonlyArray<string>): boolean {
  return selected.length > 0;
}

/**
 * The amber line when the head count and the people ticked disagree. It only warns, it never blocks. Nothing is said
 * when the booking has no party size recorded.
 */
export function headCountLine(partySize: number, selectedCount: number): string | null {
  if (!(partySize > 0) || partySize === selectedCount) return null;
  return `This booking is for ${partySize} ${partySize === 1 ? "traveller" : "travellers"}; ${selectedCount} selected.`;
}
