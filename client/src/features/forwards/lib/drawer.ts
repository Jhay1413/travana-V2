import { gbp, plural } from "@/lib/money";
import type { ForwardMonthBookingRow, ForwardMonthBookingsResponse } from "../types";
import { dayMonthYear, weekdayDayMonth, windowLabel } from "./dates";
import { NO_OPERATOR, bookingRowHref, tripText } from "./upcoming";

export type DrawerSortKey = "paymentDate" | "commission" | "agent";
export type SortDir = "asc" | "desc";

export interface DrawerSort {
  key: DrawerSortKey;
  dir: SortDir;
}

export const UNASSIGNED_AGENT = "Unassigned";
export const DEFAULT_DRAWER_SORT: DrawerSort = { key: "paymentDate", dir: "asc" };
export const SORT_LABELS: Record<DrawerSortKey, string> = { paymentDate: "Paid date", commission: "Commission", agent: "Agent" };

/** Clicking the active key flips the direction; a new key starts at its natural order (date and agent A-Z, commission biggest first). */
export function nextSort(current: DrawerSort, key: DrawerSortKey): DrawerSort {
  if (current.key === key) return { key, dir: current.dir === "asc" ? "desc" : "asc" };
  return { key, dir: key === "commission" ? "desc" : "asc" };
}

export function sortDrawerRows(rows: ForwardMonthBookingRow[], sort: DrawerSort): ForwardMonthBookingRow[] {
  const sign = sort.dir === "asc" ? 1 : -1;
  const agent = (r: ForwardMonthBookingRow) => r.agentName?.trim() || UNASSIGNED_AGENT;
  return [...rows].sort((a, b) => {
    let c = 0;
    if (sort.key === "commission") c = a.commission - b.commission;
    else if (sort.key === "agent") c = agent(a).localeCompare(agent(b), "en-GB");
    else c = a.paymentDate.localeCompare(b.paymentDate);
    // Ties fall back to payment date then client name then booking id so the order is stable.
    return c !== 0 ? c * sign : a.paymentDate.localeCompare(b.paymentDate) || a.clientName.localeCompare(b.clientName, "en-GB") || a.bookingId.localeCompare(b.bookingId);
  });
}

export interface DrawerRow {
  bookingId: string;
  href: string;
  paidOn: string;
  who: string;
  trip: string;
  agent: string;
  operator: string;
  travelDate: string;
  commission: string;
  fullyPaid: boolean;
}

export interface DrawerModel {
  window: string;
  totals: string;
  empty: boolean;
  rows: DrawerRow[];
}

export function buildDrawer(r: ForwardMonthBookingsResponse, sort: DrawerSort): DrawerModel {
  const t = r.totals;
  return {
    window: `Holidays departing ${windowLabel(r.travelFrom, r.travelTo)}`,
    totals: `${plural(t.bookings, "booking")} · ${gbp(t.commission)} commission · ${gbp(t.commissionPaid)} on paid balances · ${gbp(t.commissionUnpaid)} on unpaid balances`,
    empty: r.bookings.length === 0,
    rows: sortDrawerRows(r.bookings, sort).map((b) => ({
      bookingId: b.bookingId,
      href: bookingRowHref(b),
      paidOn: weekdayDayMonth(b.paymentDate),
      who: b.clientName,
      trip: tripText(b),
      agent: b.agentName?.trim() || UNASSIGNED_AGENT,
      operator: b.operatorName?.trim() || NO_OPERATOR,
      travelDate: dayMonthYear(b.travelDate),
      commission: gbp(b.commission),
      fullyPaid: b.fullyPaid,
    })),
  };
}
