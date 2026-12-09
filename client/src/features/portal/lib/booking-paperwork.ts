import type { ChecklistStepKey, PickUpMethod } from "@shared/booking-checklist";
import type { PortalDocument } from "@shared/portal-documents";
import type { PortalChecklistStep } from "@shared/portal-booking-checklist";
import { toRoman } from "./quote-format";

/** "240 KB", "1.4 MB": decimal units, one decimal only when it helps. "" when the size is not known. */
export function formatFileSize(bytes: number | null | undefined): string {
  if (typeof bytes !== "number" || !Number.isFinite(bytes) || bytes <= 0) return "";
  if (bytes < 1000) return `${Math.round(bytes)} B`;
  if (bytes < 1_000_000) return `${Math.max(1, Math.round(bytes / 1000))} KB`;
  const mb = bytes / 1_000_000;
  return `${mb >= 10 ? Math.round(mb) : Math.round(mb * 10) / 10} MB`;
}

/** The small line under a document's name: "PDF · Tickets · 240 KB", leaving out what is not known. */
export function documentDetail(doc: Pick<PortalDocument, "kind" | "category" | "sizeBytes">): string {
  return [doc.kind, doc.category ?? "", formatFileSize(doc.sizeBytes)].map((part) => part.trim()).filter(Boolean).join(" · ");
}

/** The closing note under the documents list. No message is sent to the customer, so it only says what the page does. */
export const DOCUMENTS_NOTE = "Your tickets and documents will show here when they are ready.";

export interface ChecklistRow {
  key: ChecklistStepKey;
  numeral: string;
  label: string;
  note: string;
  done: boolean;
  status: "✓ Done" | "To do";
}

const ROW_ORDER: ReadonlyArray<ChecklistStepKey> = ["passportInfo", "ticketsInHouse", "checkIn", "ticketsPickUp", "completed"];

const ROW_LABEL: Record<ChecklistStepKey, string> = {
  passportInfo: "Passport details",
  ticketsInHouse: "Tickets",
  checkIn: "Check in",
  ticketsPickUp: "Tickets collected",
  completed: "Ready to travel",
};

const PICK_UP_NOTE: Record<PickUpMethod, string> = {
  in_shop: "Collected in shop",
  emailed: "Emailed to you",
  posted: "Posted to you",
};

function noteFor(step: PortalChecklistStep): string {
  switch (step.key) {
    case "passportInfo":
      return step.done ? "We have them for everyone" : `${step.passengersReady ?? 0} of ${step.passengersTotal ?? 0} ready. Add the rest above`;
    case "ticketsInHouse":
      if (!step.done) return "Not here yet. They will show on this page when they are ready";
      return (step.visibleFiles ?? 0) > 0 ? "Ready to download above" : "We have your tickets";
    case "checkIn":
      if (!step.done) return "Not done yet";
      return (step.visibleFiles ?? 0) > 0 ? "Boarding passes are ready to download above" : "You're checked in";
    case "ticketsPickUp":
      if (!step.done) return "Not yet";
      return step.pickUpMethod ? PICK_UP_NOTE[step.pickUpMethod] : "Done";
    case "completed":
      return step.done ? "Everything is ready" : "We're still getting things ready";
  }
}

/**
 * The "Before you go" list: the five steps the server works out for the booking (the same ones the agency sees), in
 * their fixed order and numbered in Roman numerals. `null` (still loading, or failed) gives no rows rather than a guess.
 */
export function buildChecklist(steps: ReadonlyArray<PortalChecklistStep> | null): ChecklistRow[] {
  if (!steps) return [];
  return ROW_ORDER.flatMap((key) => steps.filter((s) => s.key === key).slice(0, 1)).map((step, i) => ({
    key: step.key,
    numeral: toRoman(i + 1),
    label: ROW_LABEL[step.key],
    note: noteFor(step),
    done: step.done,
    status: step.done ? ("✓ Done" as const) : ("To do" as const),
  }));
}
