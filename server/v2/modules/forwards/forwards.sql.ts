import { and, gte, lte, sql, type SQL, type SQLWrapper } from "drizzle-orm";
import { booking } from "@shared/schema";
import { legacyTickExpr, paidInFullExpr, paidInFullOf } from "../balances/balances.sql";
import { totalBookingCommissionExpr } from "../../utils/commission-sql";
import { bookingDealScopeConds } from "../agent-profile/agent-profile.sql";
import { FORWARD_LEAD_DAYS } from "./forwards.types";

/**
 * One definition of "an included booking" and of every figure, shared by all forwards queries so
 * the endpoints reconcile. Callers join transaction, client_table and (for paid) booking_departure_checks.
 */

/** Literal, not a bound parameter: `date - $1` is ambiguous to Postgres. */
const LEAD = sql.raw(String(FORWARD_LEAD_DAYS));

/** Payment date of the booking (a date): travel_date - 56 days. */
export function paymentDateExpr(): SQL<string> {
  return sql<string>`(${booking.travel_date} - ${LEAD})`;
}

/** Payment month as YYYY-MM. */
export function paymentMonthExpr(): SQL<string> {
  return sql<string>`to_char(${booking.travel_date} - ${LEAD}, 'YYYY-MM')`;
}

/**
 * Org (through the client) and a live booking (shared rule: booking active and not LOST, not a test deal; the
 * deal's own is_active flag is NOT required, so a lost quote on the same deal never removes it),
 * travelling in [fromYmd, toYmd] inclusive.
 */
export function forwardConds(orgId: string, fromYmd: string, toYmd: string): SQL {
  return and(
    ...bookingDealScopeConds({ orgId }),
    gte(booking.travel_date, fromYmd),
    lte(booking.travel_date, toYmd),
  ) as SQL;
}

/**
 * Booking commission (package + line items, computed once per booking) + the booking's active upsell commission,
 * whatever the upsell's added_at. `upsellCommission` is the pre-grouped upsell subquery's commission column
 * (LEFT JOINed once per query, so a booking without upsells reads NULL = 0).
 */
export function forwardCommissionExpr(upsellCommission: SQLWrapper): SQL<number> {
  return sql<number>`(${totalBookingCommissionExpr(booking.id)} + COALESCE(${upsellCommission}, 0))`;
}

/** Booking sales price + active upsell sales (same definition as windowSalesExpr, without the window). */
export function forwardSalesExpr(upsellSales: SQLWrapper): SQL<number> {
  return sql<number>`(COALESCE(CAST(${booking.sales_price} AS DECIMAL), 0) + COALESCE(${upsellSales}, 0))`;
}

/**
 * Balance paid: THE shared paid-in-full rule (balances.sql): payments reach the booking total, or the old Fully paid tick
 * still counts. Callers LEFT JOIN booking_departure_checks and booking_balance_state. Pass `money` (bookingMoneyOnce,
 * joined by the caller) to read total and paid from it instead of running them again.
 */
export function fullyPaidExpr(money?: { total: SQL<number>; paid: SQL<number> }): SQL<boolean> {
  return money ? paidInFullOf(money.total, money.paid, legacyTickExpr()) : paidInFullExpr();
}
