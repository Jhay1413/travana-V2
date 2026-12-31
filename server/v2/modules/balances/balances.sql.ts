import { sql, type SQL, type SQLWrapper } from "drizzle-orm";
import { booking, bookingBalanceState, bookingDepartureChecks, bookingPayments, org_tour_operator } from "@shared/schema";
import { bookingExtrasTotalExpr, totalUpsellSalesExpr } from "../../utils/commission-sql";
import { DEFAULT_BALANCE_DUE_WEEKS } from "../departures/departures.math";

// THE SQL money and date rules of Balances: one place every reader (Balances, Departures, Forwards, the Daily Brief,
// the booking checklist, the dashboard) takes "total", "paid", "paid in full" and "due date" from. balances.math.ts is
// the TypeScript twin; balances.paid-rule.integration.test.ts keeps the two equal.
//
// Callers join booking (and its transaction / client scope) and LEFT JOIN booking_departure_checks (the old tick) and
// booking_balance_state (a moved due date, an undone tick). effectiveDueDateExpr also needs org_tour_operator joined
// to this organisation (as finalBalanceDateExpr does). All figures are numeric pence; wrap with pgInt() to read them.
//
// The "...Of" functions take the total / paid / tick as SQL fragments so a query can compute them ONCE (in a derived
// table) and reuse the columns; the plain functions compute them from the booking row.

/** Whole pence as a number out of a numeric expression (node-pg returns bigint as text: read it with Number()). */
export function pgInt(expr: SQLWrapper): SQL<string> {
  return sql<string>`(${expr})::bigint`;
}

/**
 * Booking total in pence: sales - discounts + service charge + extras not in the package + active upsells. The same
 * formula as customerPrice().total plus upsells (math.totalPenceOf); every part is numeric(10,2) so rounding the sum
 * equals summing the rounded parts.
 */
export function bookingTotalPenceExpr(): SQL<number> {
  return sql<number>`ROUND((
    COALESCE(CAST(${booking.sales_price} AS DECIMAL), 0)
    - COALESCE(CAST(${booking.discounts} AS DECIMAL), 0)
    + COALESCE(CAST(${booking.service_charge} AS DECIMAL), 0)
    + ${bookingExtrasTotalExpr(booking.id)}
    + ${totalUpsellSalesExpr(booking.id)}
  ) * 100)`;
}

/** Money received in pence: live (not deleted) payments plus the booking's wallet credit. */
export function bookingPaidPenceExpr(): SQL<number> {
  return sql<number>`(
    COALESCE((SELECT SUM(ROUND(${bookingPayments.amount} * 100)) FROM ${bookingPayments}
      WHERE ${bookingPayments.bookingId} = ${booking.id} AND ${bookingPayments.deletedAt} IS NULL), 0)
    + ROUND(COALESCE(CAST(${booking.wallet_credit} AS DECIMAL), 0) * 100)
  )`;
}

/**
 * Total and paid computed ONCE per booking row (see utils/money-once): `.leftJoin(join, sql`true`)`, then feed
 * `total` / `paid` to the "...Of" rules. Use it whenever a query reads the money rules more than once.
 */
export function bookingMoneyOnce(): { join: SQL; total: SQL<number>; paid: SQL<number> } {
  return {
    join: sql`LATERAL (SELECT ${bookingTotalPenceExpr()} AS total_pence, ${bookingPaidPenceExpr()} AS paid_pence OFFSET 0) AS money`,
    total: sql<number>`money.total_pence`,
    paid: sql<number>`money.paid_pence`,
  };
}

/** The old "Fully paid" tick counts: it is set and an admin has not undone it. */
export function legacyTickExpr(): SQL<boolean> {
  return sql<boolean>`(${bookingDepartureChecks.fullyPaid} IS TRUE AND ${bookingBalanceState.legacyPaidClearedAt} IS NULL)`;
}

/** Payments reach a total above 0 (a booking with no price is never "paid" this way). */
export function paidByPaymentsOf(total: SQLWrapper, paid: SQLWrapper): SQL<boolean> {
  return sql<boolean>`(${total} > 0 AND ${paid} >= ${total})`;
}

/** THE paid-in-full rule: the tick counts, or the payments reach a total above 0. */
export function paidInFullOf(total: SQLWrapper, paid: SQLWrapper, tick: SQLWrapper): SQL<boolean> {
  return sql<boolean>`(${tick} OR ${paidByPaymentsOf(total, paid)})`;
}

/** How a paid booking got there: 'payments' when they reach the total, else 'tick' (the old mark); null when not paid. */
export function paidViaOf(total: SQLWrapper, paid: SQLWrapper, tick: SQLWrapper): SQL<string | null> {
  return sql<string | null>`(CASE WHEN ${paidByPaymentsOf(total, paid)} THEN 'payments' WHEN ${tick} THEN 'tick' ELSE NULL END)`;
}

/** Money still to come in, in pence: 0 when paid in full. */
export function stillToPayOf(total: SQLWrapper, paid: SQLWrapper, tick: SQLWrapper): SQL<number> {
  return sql<number>`(CASE WHEN ${paidInFullOf(total, paid, tick)} THEN 0 ELSE GREATEST(0, ${total} - ${paid}) END)`;
}

/** Owing: not paid in full and a total above 0 (a booking with no price is "No price set", never owing). */
export function owingOf(total: SQLWrapper, paid: SQLWrapper, tick: SQLWrapper): SQL<boolean> {
  return sql<boolean>`(NOT ${paidInFullOf(total, paid, tick)} AND ${total} > 0)`;
}

export function paidInFullExpr(): SQL<boolean> {
  return paidInFullOf(bookingTotalPenceExpr(), bookingPaidPenceExpr(), legacyTickExpr());
}

export function paidViaExpr(): SQL<string | null> {
  return paidViaOf(bookingTotalPenceExpr(), bookingPaidPenceExpr(), legacyTickExpr());
}

export function stillToPayPenceExpr(): SQL<number> {
  return stillToPayOf(bookingTotalPenceExpr(), bookingPaidPenceExpr(), legacyTickExpr());
}

export function owingExpr(): SQL<boolean> {
  return owingOf(bookingTotalPenceExpr(), bookingPaidPenceExpr(), legacyTickExpr());
}

/** The default due date: travel date minus the operator's balance-due weeks (14 when there is no operator link). */
export function defaultDueDateExpr(): SQL<string> {
  return sql<string>`(${booking.travel_date} - (COALESCE(${org_tour_operator.balance_due_weeks}, ${sql.raw(String(DEFAULT_BALANCE_DUE_WEEKS))}) * 7))`;
}

/** The due date in force: a moved date, else the operator-weeks default. Same rule as math.effectiveDue. */
export function effectiveDueDateExpr(): SQL<string> {
  return sql<string>`COALESCE(${bookingBalanceState.dueDateOverride}, ${defaultDueDateExpr()})`;
}

/** A date expression as YYYY-MM-DD text (a raw date would come back as a JS Date). */
export function ymdText(expr: SQLWrapper): SQL<string> {
  return sql<string>`to_char(${expr}, 'YYYY-MM-DD')`;
}
