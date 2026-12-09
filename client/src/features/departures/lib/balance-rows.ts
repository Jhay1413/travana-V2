import type { DepartureRow } from "../types";
import { daysAway, formatTravelDate } from "./day-labels";
import { ALL_OPTION, byTravelThenName, matchesQuery, type ListEmpty } from "./ticket-rows";

export type BalanceShow = "unpaid" | "paid" | "all";

export interface BalanceFilters {
  show: BalanceShow;
  query: string;
  /** Supplier (tour operator) name, or "all". */
  supplier: string;
}

export function filterBalances(rows: DepartureRow[], f: BalanceFilters): DepartureRow[] {
  return rows
    .filter((r) => (f.show === "all" ? true : f.show === "paid" ? r.checks.fullyPaid : !r.checks.fullyPaid))
    .filter((r) => f.supplier === ALL_OPTION || r.operatorName === f.supplier)
    .filter((r) => matchesQuery(f.query, r.haysRef, r.leadPassenger, r.destination, r.operatorName, r.supplierRef))
    .sort(byDueThenTravel);
}

/** Balance due now first, then soonest departure, then client name. */
export function byDueThenTravel(a: DepartureRow, b: DepartureRow): number {
  return Number(b.dueNow) - Number(a.dueNow) || byTravelThenName(a, b);
}

export interface BalanceCounts {
  total: number;
  paid: number;
  unpaid: number;
  /** Not paid and balance due now (server rule). */
  dueNow: number;
  /** Not paid and the final-balance date has not arrived. */
  notDueYet: number;
}

export function balanceCounts(rows: DepartureRow[]): BalanceCounts {
  const paid = rows.filter((r) => r.checks.fullyPaid).length;
  const dueNow = rows.filter((r) => r.dueNow).length;
  return { total: rows.length, paid, unpaid: rows.length - paid, dueNow, notDueYet: rows.length - paid - dueNow };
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
