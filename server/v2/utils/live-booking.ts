import { and, isNull, or, sql, type SQL } from "drizzle-orm";
import { booking, transaction } from "@shared/schema";

/**
 * THE one definition of a "live booking" for every booking-based FIGURE (profit, sales, counts, upsell
 * commission, leaderboards, targets-style actuals). Owner rule: a lost or not-active booking is removed
 * from every figure; a quote that was lost on the same deal never affects a booking.
 *
 * Callers must join `booking` and `transaction` (booking.transaction_id = transaction.id).
 *
 * - The booking's OWN row decides: booking.is_active (NULL counts as active) and booking.booking_status
 *   (NULL counts as live, only 'LOST' is out).
 * - notTestDealCond(): test deals never count; a NULL flag (legacy rows) is NOT a test deal.
 * - transaction.is_active is deliberately NOT part of it. That flag is only switched off by quote /
 *   enquiry "lost" actions, which must not remove a booking from the figures. Quote- and enquiry-based
 *   figures keep requiring transaction.is_active = true as before.
 */

/** Booking row is not soft-deleted (a NULL flag counts as active). */
export const bookingActiveCond = sql`(${booking.is_active} IS NULL OR ${booking.is_active} = true)`;

/** Booking is not lost (a NULL status counts as live). */
export function bookingNotLostCond(): SQL {
  return or(isNull(booking.booking_status), sql`${booking.booking_status} <> 'LOST'`) as SQL;
}

/**
 * THE one "not a test deal" condition, for booking, quote and enquiry figures and lists alike. A NULL is_test
 * (legacy rows; the column default is false) means "not a test", so it is IS NOT TRUE, never "= false", which
 * would silently drop those deals. Callers must join `transaction`.
 */
export function notTestDealCond(): SQL {
  return sql`${transaction.is_test} IS NOT TRUE`;
}

/** Live booking on a real (non-test) deal. See the file header for the exact meaning. */
export function liveBookingCond(): SQL {
  return and(notTestDealCond(), bookingActiveCond, bookingNotLostCond()) as SQL;
}

/** Same as liveBookingCond, as a list for spreading into and(...). */
export function liveBookingConds(): SQL[] {
  return [notTestDealCond(), bookingActiveCond, bookingNotLostCond()];
}

/**
 * "Open quote" rule: a quote on a deal that already has a live booking is not open (the deal was converted
 * and won). Use in open-quote values/counts, "open deals" and stale-quote figures only; never in close-rate
 * or funnel denominators or "quotes sent". Callers must join `transaction` (the outer deal row).
 */
export function noLiveBookingOnDealCond(): SQL {
  return sql`NOT EXISTS (SELECT 1 FROM ${booking} WHERE ${booking.transaction_id} = ${transaction.id} AND ${bookingActiveCond} AND ${bookingNotLostCond()})`;
}
