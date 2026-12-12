import type { BalanceCounts, BalanceShow } from "@shared/departures/departures-list.contract";
import type { DepartureRow } from "../types";
import { formatTravelDate } from "./day-labels";
import { ALL_OPTION, type ListEmpty } from "./ticket-rows";

export type { BalanceCounts, BalanceShow };

export interface BalanceFilters {
  show: BalanceShow;
  query: string;
  /** Supplier (tour operator) name, or "all". */
  supplier: string;
}

/** "10 bookings · 3 fully paid · 7 still to pay: 4 balance due now, 3 not due yet" */
export function balanceStatusLine(c: BalanceCounts): string {
  return `${c.total} ${c.total === 1 ? "booking" : "bookings"} · ${c.paid} fully paid · ${c.unpaid} still to pay: ${c.dueNow} balance due now, ${c.notDueYet} not due yet`;
}

/** "12 Dec" for a YYYY-MM-DD day. */
function shortDay(ymd: string): string {
  return formatTravelDate(ymd).slice(4);
}

/** Under the paid pill: "Balance due" now, else "Due 12 Dec" (the final-balance date); nothing once paid. */
export function dueBadge(row: Pick<DepartureRow, "dueNow" | "finalBalanceDate" | "checks">): { label: string; tone: PaidPillTone } | null {
  if (row.checks.fullyPaid) return null;
  return row.dueNow ? { label: "Balance due", tone: "bad" } : { label: `Due ${shortDay(row.finalBalanceDate)}`, tone: "plain" };
}

export function balanceEmpty(f: BalanceFilters): ListEmpty {
  const clean = f.show === "unpaid" && !f.query.trim() && f.supplier === ALL_OPTION;
  return clean
    ? { title: "Everything is paid", hint: "Every booking in the list is fully paid." }
    : { title: "No bookings match", hint: "Try another search or supplier." };
}

export type PaidPillTone = "good" | "warn" | "bad" | "plain";

/** The pill under the Fully paid tick: Paid / Not paid (amber when leaving within 7 days). */
export function paidPill(paid: boolean, days: number): { label: string; tone: PaidPillTone } {
  if (paid) return { label: "Paid", tone: "good" };
  return { label: "Not paid", tone: days <= 7 ? "warn" : "plain" };
}
