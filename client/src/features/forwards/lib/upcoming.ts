import { dealTypeHref } from "@/lib/deal-links";
import { gbp, plural } from "@/lib/money";
import type { ForwardBookingRow, ForwardUpcomingResponse } from "../types";
import { weekdayDayMonth } from "./dates";

export const NO_OPERATOR = "Not set";
export const UPCOMING_EMPTY = "No commission is due in the next 14 days.";

export interface UpcomingRow {
  bookingId: string;
  href: string;
  paidOn: string;
  who: string;
  trip: string;
  operator: string;
  commission: string;
  fullyPaid: boolean;
}

export interface UpcomingModel {
  subtitle: string;
  empty: boolean;
  rows: UpcomingRow[];
}

/** "Lanzarote, departs Fri 5 Feb" (destination, else the holiday title). */
export function tripText(b: Pick<ForwardBookingRow, "destination" | "title" | "travelDate">): string {
  const place = b.destination?.trim() || b.title?.trim() || "";
  const departs = `departs ${weekdayDayMonth(b.travelDate)}`;
  return place ? `${place}, ${departs}` : `Departs ${weekdayDayMonth(b.travelDate)}`;
}

export function bookingRowHref(b: Pick<ForwardBookingRow, "bookingId" | "clientId">): string {
  return dealTypeHref("booking", b.bookingId, b.clientId);
}

export function buildUpcoming(r: ForwardUpcomingResponse): UpcomingModel {
  return {
    subtitle: `${gbp(r.totals.commission)} from ${plural(r.totals.bookings, "booking")} · ${r.totals.bookingsUnpaid} not marked fully paid`,
    empty: r.bookings.length === 0,
    rows: r.bookings.map((b) => ({
      bookingId: b.bookingId,
      href: bookingRowHref(b),
      paidOn: weekdayDayMonth(b.paymentDate),
      who: b.clientName,
      trip: tripText(b),
      operator: b.operatorName?.trim() || NO_OPERATOR,
      commission: gbp(b.commission),
      fullyPaid: b.fullyPaid,
    })),
  };
}

/** The month (YYYY-MM) of the last payment date in the listed rows, so the drawer covers a window that runs into next month; null when empty. */
export function lastPaymentMonth(rows: Array<Pick<ForwardBookingRow, "paymentDate">>): string | null {
  let last = "";
  for (const r of rows) if (r.paymentDate > last) last = r.paymentDate;
  return last ? last.slice(0, 7) : null;
}
