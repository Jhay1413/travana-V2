/**
 * Within-day ordering rules for trip add-ons, shared by the staff Trip card and the customer
 * quote journey so both lay a day out the same way. Pure, no React.
 *
 * Section ranks inside a day. Itinerary stops use "0" (outbound flight) to "5"; "-" sorts before
 * them so pre-departure extras land ahead of that day's flight, and "6" puts the rest after the
 * day's itinerary. Compare keys with plain code-point comparison.
 */
export const BEFORE_FLIGHT = "-";
export const AFTER_ITINERARY = "6";
/** Arrival-day airport pick-up: after the outbound flight ("0"/"1"), before hotel check-in ("3"). */
export const ARRIVAL_TRANSFER = "2";

/** Where a transfer sits in its day: to the airport goes before the flight, from the airport after it, any other after the itinerary. */
export function transferSection(pickUp: string | null | undefined, dropOff: string | null | undefined): string {
  if (/airport/i.test(dropOff ?? "")) return BEFORE_FLIGHT;
  if (/airport/i.test(pickUp ?? "")) return ARRIVAL_TRANSFER;
  return AFTER_ITINERARY;
}

/**
 * The "HH:mm" of an ISO date-time as written, or "" when it has no time or is exactly midnight
 * (a date stored without a time arrives as T00:00 and must be read as date-only).
 */
export function clockOrEmpty(value: string | null | undefined): string {
  const match = /[T ](\d{2}):(\d{2})/.exec(value ?? "");
  if (!match) return "";
  return match[1] === "00" && match[2] === "00" ? "" : `${match[1]}:${match[2]}`;
}
