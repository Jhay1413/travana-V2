import { BALANCES_PATH, TICKETS_PATH, type DepartureSummary } from "@/features/departures";
import { plural } from "./money";

export type AlertDot = "amber" | "red" | "blue" | "purple";

export interface AlertTile {
  key: "not-paid-soon" | "not-paid" | "departing" | "missing";
  label: string;
  value: string;
  sub: string;
  href: string;
  dot: AlertDot;
}

/** "1 passport, 1 ticket set, 1 balance"; zero parts are skipped; "Nothing missing" when empty. */
export function missingBreakdownText(b: DepartureSummary["missingBreakdown"]): string {
  const parts: string[] = [];
  if (b.passportMissing > 0) parts.push(plural(b.passportMissing, "passport"));
  if (b.ticketsNotIn > 0) parts.push(plural(b.ticketsNotIn, "ticket set"));
  if (b.notPaid > 0) parts.push(plural(b.notPaid, "balance"));
  return parts.length === 0 ? "Nothing missing" : parts.join(", ");
}

/** The four link tiles under the profit tiles. Counts only: the app does not record what customers owe. A balance is due once today is on or past the booking's final-balance date. */
export function buildAlertStrip(s: DepartureSummary): AlertTile[] {
  return [
    {
      key: "not-paid-soon",
      label: "Not paid, leaving in 7 days",
      // Both balance tiles read the due set (the same one as Balances to collect), so they cannot disagree with the card.
      value: plural(s.balancesDueByDeparture.within7Days, "booking"),
      sub: "Balance due, not marked fully paid",
      href: BALANCES_PATH,
      dot: "amber",
    },
    {
      key: "not-paid",
      label: "Balance due, not paid",
      value: plural(s.balancesDueByDeparture.total, "booking"),
      sub: "Past their final balance date",
      href: BALANCES_PATH,
      dot: "red",
    },
    {
      key: "departing",
      label: "Departing in 14 days",
      value: plural(s.upcoming, "trip"),
      sub: plural(s.travellers, "traveller"),
      href: TICKETS_PATH,
      dot: "blue",
    },
    {
      key: "missing",
      label: "Missing before travel",
      value: plural(s.missingBeforeTravel, "item"),
      sub: s.missingBeforeTravel === 0 ? "Nothing missing" : missingBreakdownText(s.missingBreakdown),
      href: TICKETS_PATH,
      dot: "purple",
    },
  ];
}
