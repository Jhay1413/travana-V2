// Pure rules for the booking checklist: what is derived, how each write changes the stored ticks, and how the
// card is put together. No database, no Express. The stored truth is booking_departure_checks; everything that
// reads it (Departures, dashboard, staff tab, Customer Hub) sees what these functions wrote.
import type {
  BookingCardStatus,
  BookingChecklistCard,
  BookingDocFile,
  BookingDocGroup,
  BookingHistoryEntry,
  BookingMoneyLine,
  BookingPassengerChip,
  ChecklistStep,
  ChecklistStepActionBody,
  PassengerGap,
  PickUpMethod,
  StepAction,
} from "@shared/booking-checklist";
import { BOOKING_DOC_SECTIONS, SECTION_LABEL } from "@shared/booking-documents";
import { passportGapsForTrip } from "@shared/passenger-rules";
import { AppError } from "../../utils/error-handler";
import { ukDateString } from "../../utils/london-dates";
import { daysUntil, isDueOn } from "../departures/departures.math";
import type {
  BookingFacts,
  BookingFileFact,
  ChecksState,
  Conditions,
  DerivedStepKey,
  HistoryDraft,
  HistoryRowFact,
  PassengerFact,
} from "./booking-checklist.types";

const DAY_MS = 86_400_000;

export const DEFAULT_STATE: ChecksState = {
  checkIn: false,
  ticketsInHouse: false,
  passportInfo: false,
  ticketsPickUp: false,
  completed: false,
  fullyPaid: false,
  passportInfoAuto: false,
  ticketsInHouseAuto: false,
  checkInAuto: false,
  ticketsPickUpMethod: null,
  ticketsPickUpBy: null,
  ticketsPickUpByName: null,
  ticketsPickUpAt: null,
  lastChangeBy: null,
  lastChangeByName: null,
  lastChangeAt: null,
  lastChangeWhat: null,
};

const AUTO_KEY = { passportInfo: "passportInfoAuto", ticketsInHouse: "ticketsInHouseAuto", checkIn: "checkInAuto" } as const;
export const DERIVED_KEYS: readonly DerivedStepKey[] = ["passportInfo", "ticketsInHouse", "checkIn"];

// ─── Dates ───────────────────────────────────────────────────────────────────────────────────────

/** Travel date plus the nights (YYYY-MM-DD); no nights recorded = the travel date itself. */
export function returnDateOf(travelDate: string, nights: number | null | undefined): string {
  const n = Number.isFinite(nights) && (nights as number) > 0 ? Math.floor(nights as number) : 0;
  return new Date(Date.parse(`${travelDate}T00:00:00Z`) + n * DAY_MS).toISOString().slice(0, 10);
}

// ─── Who is travelling ───────────────────────────────────────────────────────────────────────────

/**
 * The passengers on the booking. An explicit list keeps only ids that still exist on the client; when nothing is
 * left (every linked passenger was deleted) it falls back to everyone saved, like no list at all.
 */
export function resolveOnBooking(all: PassengerFact[], linkedIds: string[]): { onBooking: PassengerFact[]; explicit: boolean } {
  if (linkedIds.length > 0) {
    const wanted = new Set(linkedIds);
    const chosen = all.filter((p) => wanted.has(p.id));
    if (chosen.length > 0) return { onBooking: chosen, explicit: true };
  }
  return { onBooking: all, explicit: false };
}

export function gapsOf(p: PassengerFact, returnDate: string): PassengerGap[] {
  return passportGapsForTrip(p, returnDate);
}

// ─── Derivation ──────────────────────────────────────────────────────────────────────────────────

/** The three derived conditions. Depends only on data, never on today's date. */
export function deriveConditions(input: {
  onBooking: PassengerFact[];
  returnDate: string;
  ticketFiles: number;
  boardingFiles: number;
}): Conditions {
  const { onBooking, returnDate } = input;
  return {
    passportInfo: onBooking.length > 0 && onBooking.every((p) => gapsOf(p, returnDate).length === 0),
    ticketsInHouse: input.ticketFiles >= 1,
    checkIn: input.boardingFiles >= 1 && input.boardingFiles >= onBooking.length,
  };
}

// ─── History wording ─────────────────────────────────────────────────────────────────────────────

export const PICK_UP_LABEL: Record<PickUpMethod, string> = {
  in_shop: "Collected in shop",
  emailed: "Emailed to client",
  posted: "Posted to client",
};

export function stepHistory(step: keyof Conditions | "ticketsPickUp" | "completed", on: boolean, method?: PickUpMethod | null): HistoryDraft {
  switch (step) {
    case "passportInfo":
      return on
        ? { kind: "passport_info_on", what: "Passport info complete", effect: "Customer Hub: passports done. Departures: Passport info ticked." }
        : { kind: "passport_info_off", what: "Passport info incomplete", effect: "Customer Hub: passports to do. Departures: Passport info unticked." };
    case "ticketsInHouse":
      return on
        ? { kind: "tickets_in_house_on", what: "Tickets in house", effect: "Customer Hub: tickets step done. Departures: Tickets in house ticked." }
        : { kind: "tickets_in_house_off", what: "Tickets removed", effect: "Customer Hub: tickets step to do. Departures: Tickets in house unticked." };
    case "checkIn":
      return on
        ? { kind: "check_in_on", what: "Checked in", effect: "Customer Hub: check-in done. Departures: Check in ticked." }
        : { kind: "check_in_off", what: "Check-in undone", effect: "Customer Hub: check-in to do. Departures: Check in unticked." };
    case "ticketsPickUp":
      return on
        ? {
            kind: "tickets_pick_up_on",
            what: "Tickets picked up",
            effect: `${method ? PICK_UP_LABEL[method] : "Method not recorded"}. Departures: Tickets pick up ticked.`,
          }
        : { kind: "tickets_pick_up_off", what: "Pick-up undone", effect: "Departures: Tickets pick up unticked." };
    case "completed":
      return on
        ? { kind: "completed_on", what: "Booking completed", effect: "Customer Hub and Departures: marked completed." }
        : { kind: "completed_off", what: "Booking reopened", effect: "Customer Hub and Departures: no longer completed." };
  }
}

export function filesUploadedHistory(sectionLabel: string, count: number): HistoryDraft {
  return {
    kind: "files_uploaded",
    what: `${sectionLabel}: ${count} ${count === 1 ? "file" : "files"} uploaded`,
    effect: "Added to the client's Customer Hub.",
  };
}

export function visibilityHistory(fileName: string, visible: boolean): HistoryDraft {
  return visible
    ? { kind: "file_shared", what: "Shared with client", effect: `${fileName} added to the Customer Hub.` }
    : { kind: "file_hidden", what: "Hidden from client", effect: `${fileName} removed from the Customer Hub.` };
}

export function fileDeletedHistory(fileName: string): HistoryDraft {
  return { kind: "file_deleted", what: `${fileName} deleted`, effect: "Removed from the booking and the Customer Hub." };
}

export function sectionChangedHistory(fileName: string, sectionLabel: string): HistoryDraft {
  return { kind: "file_moved", what: `${fileName} moved to ${sectionLabel}`, effect: null };
}

export function passportSavedHistory(firstName: string): HistoryDraft {
  const name = firstName.trim() || "The passenger";
  return { kind: "passport_saved", what: "Passport saved in Customer Hub", effect: `${name}'s details were saved by the client.` };
}

export function passengersChangedHistory(count: number): HistoryDraft {
  return { kind: "passengers_changed", what: "Passengers changed", effect: `Now ${count} ${count === 1 ? "passenger" : "passengers"} on this booking.` };
}

// ─── Writes ──────────────────────────────────────────────────────────────────────────────────────

export interface WriteResult {
  state: ChecksState;
  events: HistoryDraft[];
  /** Plain sentences for the status banner / the Departures toast. */
  notices: string[];
}

const KEEP_NOTICE: Record<DerivedStepKey, string> = {
  passportInfo: "Still done: every passenger's passport details are complete",
  ticketsInHouse: "Still done: ticket files are uploaded",
  checkIn: "Still done: boarding passes are in for everyone",
};

const STEP_LABEL: Record<DerivedStepKey | "ticketsPickUp", string> = {
  passportInfo: "Passport info",
  ticketsInHouse: "Tickets in house",
  checkIn: "Check in",
  ticketsPickUp: "Tickets pick up",
};

/** What a sync does with each derived step (see the write-rule table). `completed` is cleared when a step drops. */
export function applySync(current: ChecksState, cond: Conditions): WriteResult {
  const state: ChecksState = { ...current };
  const events: HistoryDraft[] = [];
  let dropped = false;
  for (const key of DERIVED_KEYS) {
    const autoKey = AUTO_KEY[key];
    if (cond[key] && !state[key]) {
      state[key] = true;
      state[autoKey] = true;
      events.push(stepHistory(key, true));
    } else if (!cond[key] && state[key] && state[autoKey]) {
      state[key] = false;
      state[autoKey] = false;
      dropped = true;
      events.push(stepHistory(key, false));
    }
  }
  // A dropped step clears Completed: say so, so Departures does not lose it silently.
  if (dropped && state.completed) {
    state.completed = false;
    events.push(stepHistory("completed", false));
  }
  return { state, events, notices: [] };
}

/** True when a sync would change anything. */
export function syncChanges(current: ChecksState, cond: Conditions): boolean {
  return applySync(current, cond).events.length > 0;
}

/** Manual tick or untick of one derived step (Departures tick, tab action, undoManual). */
function manualDerived(current: ChecksState, key: DerivedStepKey, value: boolean, cond: Conditions): WriteResult {
  const state: ChecksState = { ...current };
  const autoKey = AUTO_KEY[key];
  const events: HistoryDraft[] = [];
  const notices: string[] = [];
  if (value) {
    if (!state[key]) {
      state[key] = true;
      state[autoKey] = false;
      events.push(stepHistory(key, true));
    }
    return { state, events, notices };
  }
  if (cond[key]) {
    // The data still says it is done: the tick stays, and now reads as derived.
    state[key] = true;
    state[autoKey] = true;
    notices.push(KEEP_NOTICE[key]);
    return { state, events, notices };
  }
  if (state[key]) events.push(stepHistory(key, false));
  state[key] = false;
  state[autoKey] = false;
  state.completed = false;
  return { state, events, notices };
}

export interface PickUpInput {
  method: PickUpMethod | null;
  by: string | null;
  byName: string | null;
  at: Date;
}

function manualPickUp(current: ChecksState, value: boolean, pick: PickUpInput): WriteResult {
  const state: ChecksState = { ...current };
  const events: HistoryDraft[] = [];
  if (value) {
    // Already picked up: a Departures tick (no method) changes nothing; the tab only rewrites when the method differs.
    if (current.ticketsPickUp && (pick.method === null || pick.method === current.ticketsPickUpMethod)) {
      return { state, events, notices: [] };
    }
    state.ticketsPickUp = true;
    state.ticketsPickUpMethod = pick.method;
    state.ticketsPickUpBy = pick.by;
    state.ticketsPickUpByName = pick.byName;
    state.ticketsPickUpAt = pick.at;
    events.push(stepHistory("ticketsPickUp", true, pick.method));
    return { state, events, notices: [] };
  }
  if (state.ticketsPickUp) events.push(stepHistory("ticketsPickUp", false));
  state.ticketsPickUp = false;
  state.ticketsPickUpMethod = null;
  state.ticketsPickUpBy = null;
  state.ticketsPickUpByName = null;
  state.ticketsPickUpAt = null;
  state.completed = false;
  return { state, events, notices: [] };
}

export function fourStepsDone(s: Pick<ChecksState, "checkIn" | "ticketsInHouse" | "passportInfo" | "ticketsPickUp">): boolean {
  return s.checkIn && s.ticketsInHouse && s.passportInfo && s.ticketsPickUp;
}

function setCompleted(current: ChecksState, value: boolean, notReadyMessage: string): WriteResult {
  if (value && !fourStepsDone(current)) throw new AppError(notReadyMessage, 400);
  if (current.completed === value) return { state: { ...current }, events: [], notices: [] };
  return { state: { ...current, completed: value }, events: [stepHistory("completed", value)], notices: [] };
}

/** A tick or untick from the Departures page (same request as before; pick-up carries no method). */
export function applyDepartureCheck(
  current: ChecksState,
  key: "checkIn" | "ticketsInHouse" | "passportInfo" | "ticketsPickUp" | "completed",
  value: boolean,
  cond: Conditions,
  pick: PickUpInput,
): WriteResult {
  if (key === "completed") return setCompleted(current, value, "Tick the four checks first");
  if (key === "ticketsPickUp") return manualPickUp(current, value, { ...pick, method: null });
  return manualDerived(current, key, value, cond);
}

/** An action from the tab. `bookingLabel` names the booking in the notices ("Lanzarote"). */
export function applyStepAction(
  current: ChecksState,
  body: ChecklistStepActionBody,
  cond: Conditions,
  pick: PickUpInput,
  bookingLabel: string,
): WriteResult {
  let result: WriteResult;
  let notice: string | null = null;
  switch (body.action) {
    case "markCheckedIn":
      result = manualDerived(current, "checkIn", true, cond);
      notice = `${bookingLabel}: checked in.`;
      break;
    case "undoCheckIn":
      result = manualDerived(current, "checkIn", false, cond);
      notice = `${bookingLabel}: check-in undone.`;
      break;
    case "setPickUp":
      result = manualPickUp(current, true, { ...pick, method: body.method });
      notice = `${bookingLabel}: tickets picked up (${PICK_UP_LABEL[body.method].toLowerCase()}).`;
      break;
    case "undoPickUp":
      result = manualPickUp(current, false, pick);
      notice = `${bookingLabel}: pick-up undone.`;
      break;
    case "complete":
      result = setCompleted(current, true, "Finish the other four steps first");
      notice = `${bookingLabel}: marked completed.`;
      break;
    case "reopen":
      result = setCompleted(current, false, "");
      notice = `${bookingLabel}: reopened.`;
      break;
    case "undoManual": {
      const key = body.step;
      const isManual = current[key] && !current[AUTO_KEY[key]];
      if (!isManual) throw new AppError(`${STEP_LABEL[key]} was not marked by hand`, 400);
      result = manualDerived(current, key, false, cond);
      notice = `${bookingLabel}: ${STEP_LABEL[key].toLowerCase()} unticked.`;
      break;
    }
  }
  const kept = result.notices.map((n) => `${bookingLabel}: ${n.charAt(0).toLowerCase()}${n.slice(1)}`);
  return { ...result, notices: kept.length > 0 ? kept : notice ? [notice] : [] };
}

/** The text stamped as the row's "last change": the events of this write, joined. */
export function stampText(events: HistoryDraft[]): string {
  return events.map((e) => e.what).join("; ");
}

/** The columns a state write needs: only those that differ from the stored row. */
export function diffState(before: ChecksState, after: ChecksState): Partial<ChecksState> {
  const patch: Partial<ChecksState> = {};
  const keys: Array<keyof ChecksState> = [
    "checkIn", "ticketsInHouse", "passportInfo", "ticketsPickUp", "completed",
    "passportInfoAuto", "ticketsInHouseAuto", "checkInAuto",
    "ticketsPickUpMethod", "ticketsPickUpBy", "ticketsPickUpByName", "ticketsPickUpAt",
  ];
  for (const k of keys) {
    const a = before[k];
    const b = after[k];
    const same = a instanceof Date && b instanceof Date ? a.getTime() === b.getTime() : a === b;
    if (!same) (patch as Record<string, unknown>)[k] = b;
  }
  return patch;
}

// ─── Card ────────────────────────────────────────────────────────────────────────────────────────

export function statusOf(state: ChecksState, returnDate: string, today: string): BookingCardStatus {
  if (state.completed) return "completed";
  if (returnDate < today) return "travelled";
  if (fourStepsDone(state)) return "ready";
  return "upcoming";
}

export function daysToGo(travelDate: string, today: string): number | null {
  const left = daysUntil(today, travelDate);
  return left > 0 ? left : null;
}

/** Paid = the shared paid-in-full rule (derived from payments, see balances.sql); the due date is the one in force. */
export function moneyLine(paidInFull: boolean, owing: boolean, travelDate: string, effectiveDue: string, today: string): BookingMoneyLine {
  if (paidInFull) return { state: "paid" };
  // A booking with no price is never owing, so never due (Balances shows it as "No price set").
  return { state: "balanceDue", date: effectiveDue, dueNow: owing && isDueOn(travelDate, effectiveDue, today), noPrice: !owing };
}

function sourceOf(done: boolean, auto: boolean): "derived" | "manual" | null {
  if (!done) return null;
  return auto ? "derived" : "manual";
}

export interface CardInput {
  facts: BookingFacts;
  state: ChecksState;
  all: PassengerFact[];
  onBookingIds: Set<string>;
  explicit: boolean;
  files: BookingFileFact[];
  history: HistoryRowFact[];
  canEdit: boolean;
  today: string;
}

function pickUpSub(state: ChecksState): string {
  if (!state.ticketsPickUp) return "Not picked up yet";
  return state.ticketsPickUpMethod ? PICK_UP_LABEL[state.ticketsPickUpMethod] : "Marked done, method not recorded";
}

export function buildSteps(input: {
  state: ChecksState;
  onBooking: PassengerFact[];
  returnDate: string;
  ticketFiles: number;
  boardingFiles: number;
  canEdit: boolean;
}): ChecklistStep[] {
  const { state, onBooking, returnDate, canEdit } = input;
  const total = onBooking.length;
  const ready = onBooking.filter((p) => gapsOf(p, returnDate).length === 0).length;
  const act = (actions: StepAction[]): StepAction[] => (canEdit ? actions : []);

  const passportSource = sourceOf(state.passportInfo, state.passportInfoAuto);
  const ticketsSource = sourceOf(state.ticketsInHouse, state.ticketsInHouseAuto);
  const checkInSource = sourceOf(state.checkIn, state.checkInAuto);

  const steps: ChecklistStep[] = [
    {
      key: "passportInfo",
      label: "Passport info",
      done: state.passportInfo,
      source: passportSource,
      isNext: false,
      sub:
        passportSource === "manual"
          ? "Marked done by hand"
          : state.passportInfo
            ? "Passport details complete for everyone"
            : `${ready} of ${total} ${total === 1 ? "passenger" : "passengers"} ready`,
      actions: act(
        passportSource === "manual"
          ? [{ type: "undoManual", step: "passportInfo" }]
          : state.passportInfo
            ? []
            : [{ type: "goToDetails" }],
      ),
    },
    {
      key: "ticketsInHouse",
      label: "Tickets in house",
      done: state.ticketsInHouse,
      source: ticketsSource,
      isNext: false,
      sub:
        ticketsSource === "manual"
          ? "Marked done by hand"
          : state.ticketsInHouse
            ? `${input.ticketFiles} ticket ${input.ticketFiles === 1 ? "file" : "files"} uploaded`
            : "No ticket files uploaded yet",
      actions: act(ticketsSource === "manual" ? [{ type: "undoManual", step: "ticketsInHouse" }] : []),
    },
    {
      key: "checkIn",
      label: "Check in",
      done: state.checkIn,
      source: checkInSource,
      isNext: false,
      sub:
        checkInSource === "manual"
          ? "Marked checked in"
          : state.checkIn
            ? "Boarding passes are in for everyone"
            : `${Math.min(input.boardingFiles, total)} of ${total} boarding ${total === 1 ? "pass" : "passes"}`,
      actions: act(checkInSource === "manual" ? [{ type: "undoCheckIn" }] : state.checkIn ? [] : [{ type: "markCheckedIn" }]),
    },
    {
      key: "ticketsPickUp",
      label: "Tickets pick up",
      done: state.ticketsPickUp,
      source: state.ticketsPickUp ? "manual" : null,
      isNext: false,
      sub: pickUpSub(state),
      actions: act(state.ticketsPickUp ? [{ type: "undoPickUp" }] : [{ type: "setPickUp" }]),
    },
    {
      key: "completed",
      label: "Completed",
      done: state.completed,
      source: state.completed ? "manual" : null,
      isNext: false,
      sub: state.completed ? "Booking completed" : fourStepsDone(state) ? "All four steps are done" : "Finish the other four steps first",
      actions: act(state.completed ? [{ type: "reopen" }] : [{ type: "complete", disabled: !fourStepsDone(state) }]),
    },
  ];
  const next = steps.find((s) => !s.done);
  if (next) next.isNext = true;
  return steps;
}

function passengerChips(all: PassengerFact[], onBookingIds: Set<string>, returnDate: string): BookingPassengerChip[] {
  return all.map((p) => {
    const gaps = gapsOf(p, returnDate);
    const missing = gaps.includes("passportNumber") || gaps.includes("passportExpiry");
    return {
      id: p.id,
      isLead: p.isLead,
      name: p.name,
      onBooking: onBookingIds.has(p.id),
      ready: gaps.length === 0,
      flag: gaps.length === 0 ? null : missing ? "missing" : "check",
      gaps,
    };
  });
}

function toDocFile(f: BookingFileFact): BookingDocFile {
  return { id: f.id, name: f.name, sizeBytes: f.sizeBytes, uploadedAt: f.uploadedAt.toISOString(), clientVisible: f.clientVisible, category: f.category };
}

export function buildDocuments(files: BookingFileFact[], passengerCount: number): BookingDocGroup[] {
  const groups: BookingDocGroup[] = [];
  for (const section of BOOKING_DOC_SECTIONS) {
    const inSection = files.filter((f) => f.section === section).sort((a, b) => b.uploadedAt.getTime() - a.uploadedAt.getTime());
    if (section === "other" && inSection.length === 0) continue;
    groups.push({
      section,
      label: SECTION_LABEL[section],
      needed: section === "boarding" ? Math.max(1, passengerCount) : 1,
      files: inSection.map(toDocFile),
    });
  }
  return groups;
}

export function cardTitle(f: BookingFacts): string {
  return (f.title ?? "").trim() || (f.destination ?? "").trim() || (f.operatorName ?? "").trim() || "Booking";
}

export function toHistoryEntries(rows: HistoryRowFact[]): BookingHistoryEntry[] {
  return [...rows]
    .sort((a, b) => b.at.getTime() - a.at.getTime())
    .slice(0, 3)
    .map((r) => ({ id: r.id, what: r.what, effect: r.effect, at: r.at.toISOString(), actorName: r.actorName }));
}

/** Everything about one booking the tab shows. Never contains money amounts or passport numbers. */
export function buildCard(input: CardInput): BookingChecklistCard {
  const { facts, state, today } = input;
  const returnDate = returnDateOf(facts.travelDate, facts.nights);
  const onBooking = input.all.filter((p) => input.onBookingIds.has(p.id));
  const ticketFiles = input.files.filter((f) => f.section === "tickets").length;
  const boardingFiles = input.files.filter((f) => f.section === "boarding").length;
  const steps = buildSteps({ state, onBooking, returnDate, ticketFiles, boardingFiles, canEdit: input.canEdit });
  return {
    bookingId: facts.bookingId,
    transactionId: facts.transactionId,
    operatorName: facts.operatorName,
    reference: facts.reference,
    title: cardTitle(facts),
    travelDate: facts.travelDate,
    returnDate,
    nights: facts.nights > 0 ? facts.nights : null,
    passengerCount: onBooking.length,
    partySize: facts.adult + facts.child + facts.infant,
    passengersExplicit: input.explicit,
    money: moneyLine(facts.paidInFull, facts.owing, facts.travelDate, facts.effectiveDue, today),
    status: statusOf(state, returnDate, today),
    daysToGo: daysToGo(facts.travelDate, today),
    doneCount: steps.filter((s) => s.done).length,
    steps,
    passengers: passengerChips(input.all, input.onBookingIds, returnDate),
    documents: buildDocuments(input.files, onBooking.length),
    history: toHistoryEntries(input.history),
    canEdit: input.canEdit,
  };
}

/** Not-yet-returned bookings first (soonest travel date first), then those already back (most recent first). */
export function orderCards<T extends { travelDate: string; returnDate: string }>(cards: T[], today: string): T[] {
  const open = cards.filter((c) => c.returnDate >= today).sort((a, b) => a.travelDate.localeCompare(b.travelDate));
  const done = cards.filter((c) => c.returnDate < today).sort((a, b) => b.travelDate.localeCompare(a.travelDate));
  return [...open, ...done];
}

export function todayYmd(now: Date): string {
  return ukDateString(now);
}
