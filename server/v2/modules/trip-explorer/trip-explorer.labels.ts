import {
  TRIP_STATUS_LABELS,
  type TripKind,
} from "@shared/trip-explorer/trip-explorer.contract";

export const KIND_LABELS_SINGULAR: Record<TripKind, string> = { enquiry: "Enquiry", quote: "Quote", booking: "Booking" };
export const KIND_LABELS_PLURAL: Record<TripKind, string> = { enquiry: "Enquiries", quote: "Quotes", booking: "Bookings" };

const MONTH_NAMES = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"] as const;

/** Labels that more than one stored status shares ("Lost" exists on enquiries, quotes and bookings). */
const SHARED_LABELS: ReadonlySet<string> = (() => {
  const seen = new Set<string>();
  const shared = new Set<string>();
  for (const label of Object.values(TRIP_STATUS_LABELS)) (seen.has(label) ? shared : seen).add(label);
  return shared;
})();

/** The contract's label for a status key; unknown keys fall back to the stored value. */
export function statusLabel(key: string): string {
  return TRIP_STATUS_LABELS[key] ?? key.slice(key.indexOf(":") + 1);
}

/** Like statusLabel, but a label shared by several kinds says which one ("Lost (quote)") so charts and groups stay unambiguous. */
export function uniqueStatusLabel(key: string): string {
  const label = statusLabel(key);
  return SHARED_LABELS.has(label) ? `${label} (${key.slice(0, key.indexOf(":"))})` : label;
}

/** "2026-12" -> "Dec 2026". */
export function monthLabel(month: string): string {
  const [year, m] = month.split("-");
  const name = MONTH_NAMES[Number(m) - 1];
  return name && year ? `${name} ${year}` : month;
}
