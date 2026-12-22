import { ISELL_LIMITS, type IsellBalanceStatus, type IsellServerFlag } from "@shared/isell-check/isell-check.contract";
import { daysUntil } from "../departures/departures.math";
import type { IsellCheckInput } from "./isell-check.types";

/**
 * The Tinas Travel report rules (spec section 3), computed by us when the check is READ so a "due" booking flips to
 * "overdue" on its own once its date passes. `todayYmd` is the Europe/London calendar date.
 *
 * - paid: balance due is exactly 0 (a 0 balance is never overdue, whatever the date);
 * - overdue: the due date is strictly before today and the balance is above 0;
 * - due: the due date is today or later and the balance is above 0.
 */
export function deriveBalanceStatus(balanceDuePence: number, paymentDueDate: string | null, todayYmd: string): IsellBalanceStatus | null {
  if (balanceDuePence <= 0) return "paid";
  if (paymentDueDate === null) return null;
  return paymentDueDate < todayYmd ? "overdue" : "due";
}

/** Direct debit = the balance due date is 42 to 56 days (inclusive) before the departure date. */
export function deriveDirectDebit(paymentDueDate: string | null, departureDate: string): boolean {
  if (paymentDueDate === null) return false;
  const days = daysUntil(paymentDueDate, departureDate);
  return days >= ISELL_LIMITS.directDebitMinDays && days <= ISELL_LIMITS.directDebitMaxDays;
}

export interface FlagFacts {
  /** adults + children + infants on OUR booking; null when not known. */
  bookingPartySize: number | null;
  /** What Travana has recorded as paid (payments plus wallet credit) when the check arrives; omitted/null when not known. */
  recordedPaidPence?: number | null;
}

/** Problems the server finds itself in a push. Flagged, never rejected (the push is stored). */
export function serverFlagsOf(c: IsellCheckInput, facts: FlagFacts): IsellServerFlag[] {
  const flags: IsellServerFlag[] = [];
  // An overview check only has the money and the dates (and a total only when the Overview tab showed one).
  if (c.grossTotalPence !== null && c.depositPaidPence + c.balanceDuePence !== c.grossTotalPence) flags.push("totals_mismatch");
  if (c.scope === "full") {
    if (c.costingsDepositPence !== null && c.costingsDepositPence !== c.depositPaidPence) flags.push("costings_deposit_mismatch");
  }
  if (c.paymentDueDate > c.departureDate) flags.push("due_after_departure");
  if (c.scope === "full" && c.totalPassengers !== null) {
    const party = (c.adults ?? 0) + (c.children ?? 0) + (c.infants ?? 0);
    if (party !== c.totalPassengers || c.passengerListCount !== c.totalPassengers) flags.push("passenger_count_mismatch");
    if (c.leadCount !== 1) flags.push("lead_mismatch");
    if (facts.bookingPartySize !== null && facts.bookingPartySize !== c.totalPassengers) flags.push("party_differs_from_booking");
  }
  if (typeof facts.recordedPaidPence === "number" && facts.recordedPaidPence > c.depositPaidPence) flags.push("paid_less_than_recorded");
  return flags;
}
