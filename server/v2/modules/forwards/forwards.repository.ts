import { and, asc, eq, sql } from "drizzle-orm";
import { db } from "../../config/database";
import {
  booking,
  booking_upsell,
  bookingBalanceState,
  bookingDepartureChecks,
  branches,
  shopBreakEvenTable,
  clientTable,
  tour_operator,
  transaction,
  user,
} from "@shared/schema";
import { organizationOverviewRepository } from "../organization-overview/organization-overview.repository";
import { destinationExpr } from "../departures/departures.sql";
import { totalBookingCommissionExpr } from "../../utils/commission-sql";
import { NO_FLATTEN_LIMIT } from "../../utils/money-once";
import { bookingMoneyOnce } from "../balances/balances.sql";
import { forwardCommissionExpr, forwardConds, forwardSalesExpr, fullyPaidExpr, paymentMonthExpr } from "./forwards.sql";
import type {
  AgentTotalsRaw,
  BreakEvenTotalRaw,
  ForwardBookingRaw,
  MonthlyTotalsRaw,
  OperatorCommissionRaw,
} from "./forwards.types";

const num = (v: unknown): number => Number(v ?? 0);

/**
 * Active upsell commission and sales pre-grouped to one row per booking. LEFT JOINed ONCE per query
 * (instead of two correlated sub-selects per booking row), with no row multiplication because it is
 * one row per booking_id. Same active condition as the shared upsell helpers (is_active = true).
 */
function upsellTotals() {
  return db
    .select({
      bookingId: booking_upsell.booking_id,
      commission: sql<string>`SUM(CAST(${booking_upsell.commission} AS DECIMAL))`.as("up_commission"),
      sales: sql<string>`SUM(CAST(${booking_upsell.sales_price} AS DECIMAL))`.as("up_sales"),
    })
    .from(booking_upsell)
    .where(sql`${booking_upsell.is_active} = true`)
    .groupBy(booking_upsell.booking_id)
    .as("up");
}

/**
 * Reads for the Forwards page. Every read goes through forwardConds
 * (org first, test/inactive/LOST out), so all figures use one definition of an included booking.
 *
 * Indexes worth adding (not added): booking_upsell(booking_id) (the grouped upsell scan), booking(travel_date),
 * and the line-item tables' booking_id columns if missing (the per-booking commission sub-selects).
 */
export const forwardsRepository = {
  /**
   * Totals per payment month for bookings travelling in [travelFrom, travelTo] (inclusive).
   * One grouped query; commission is also split by the paid tick (booking_departure_checks.fully_paid).
   */
  async getMonthlyTotals(orgId: string, travelFrom: string, travelTo: string): Promise<MonthlyTotalsRaw[]> {
    const up = upsellTotals();
    const money = bookingMoneyOnce();
    // NO_FLATTEN_LIMIT: flattened, every SUM / FILTER below would run its own copy of the commission and paid subqueries.
    const per = db
      .select({
        month: paymentMonthExpr().as("pay_month"),
        travelDate: booking.travel_date,
        commission: forwardCommissionExpr(up.commission).as("commission"),
        sales: forwardSalesExpr(up.sales).as("sales"),
        paid: fullyPaidExpr(money).as("paid"),
      })
      .from(booking)
      .innerJoin(transaction, eq(booking.transaction_id, transaction.id))
      .innerJoin(clientTable, eq(transaction.client_id, clientTable.id))
      .leftJoin(bookingDepartureChecks, eq(bookingDepartureChecks.bookingId, booking.id))
      .leftJoin(bookingBalanceState, eq(bookingBalanceState.bookingId, booking.id))
      .leftJoin(up, eq(up.bookingId, booking.id))
      .leftJoin(money.join, sql`true`)
      .where(forwardConds(orgId, travelFrom, travelTo))
      .limit(NO_FLATTEN_LIMIT)
      .as("per");

    const rows = await db
      .select({
        month: per.month,
        bookings: sql<number>`COUNT(*)`,
        sales: sql<string>`COALESCE(SUM(${per.sales}), 0)`,
        commission: sql<string>`COALESCE(SUM(${per.commission}), 0)`,
        commissionPaid: sql<string>`COALESCE(SUM(${per.commission}) FILTER (WHERE ${per.paid}), 0)`,
        bookingsUnpaid: sql<number>`COUNT(*) FILTER (WHERE NOT ${per.paid})`,
        lastUnpaidTravelDate: sql<string | null>`to_char(MAX(${per.travelDate}) FILTER (WHERE NOT ${per.paid}), 'YYYY-MM-DD')`,
      })
      .from(per)
      .groupBy(per.month);

    return rows.map((r) => ({
      month: r.month,
      bookings: num(r.bookings),
      sales: num(r.sales),
      commission: num(r.commission),
      commissionPaid: num(r.commissionPaid),
      bookingsUnpaid: num(r.bookingsUnpaid),
      lastUnpaidTravelDate: r.lastUnpaidTravelDate,
    }));
  },

  /** Booking commission (package + line items) per main operator; null id = no operator. */
  async getOperatorBookingCommission(orgId: string, travelFrom: string, travelTo: string): Promise<OperatorCommissionRaw[]> {
    const rows = await db
      .select({
        id: booking.main_tour_operator_id,
        name: tour_operator.name,
        commission: sql<string>`COALESCE(SUM(${totalBookingCommissionExpr(booking.id)}), 0)`,
      })
      .from(booking)
      .innerJoin(transaction, eq(booking.transaction_id, transaction.id))
      .innerJoin(clientTable, eq(transaction.client_id, clientTable.id))
      .leftJoin(tour_operator, eq(tour_operator.id, booking.main_tour_operator_id))
      .where(forwardConds(orgId, travelFrom, travelTo))
      .groupBy(booking.main_tour_operator_id, tour_operator.name);
    return rows.map((r) => ({ id: r.id, name: r.name, commission: num(r.commission) }));
  },

  /** Active upsell commission per operator: the upsell's own operator, else its booking's main operator. */
  async getOperatorUpsellCommission(orgId: string, travelFrom: string, travelTo: string): Promise<OperatorCommissionRaw[]> {
    const operatorId = sql<string | null>`COALESCE(${booking_upsell.tour_operator_id}, ${booking.main_tour_operator_id})`;
    const rows = await db
      .select({
        id: operatorId,
        name: tour_operator.name,
        commission: sql<string>`COALESCE(SUM(CAST(${booking_upsell.commission} AS DECIMAL)), 0)`,
      })
      .from(booking_upsell)
      .innerJoin(booking, eq(booking_upsell.booking_id, booking.id))
      .innerJoin(transaction, eq(booking.transaction_id, transaction.id))
      .innerJoin(clientTable, eq(transaction.client_id, clientTable.id))
      .leftJoin(tour_operator, sql`${tour_operator.id} = ${operatorId}`)
      .where(and(forwardConds(orgId, travelFrom, travelTo), sql`${booking_upsell.is_active} = true`))
      .groupBy(operatorId, tour_operator.name);
    return rows.map((r) => ({ id: r.id, name: r.name, commission: num(r.commission) }));
  },

  /** Bookings and commission per deal owner (transaction.user_id); suspended users stay in. */
  async getAgentTotals(orgId: string, travelFrom: string, travelTo: string): Promise<AgentTotalsRaw[]> {
    const up = upsellTotals();
    const rows = await db
      .select({
        id: transaction.user_id,
        name: user.name,
        bookings: sql<number>`COUNT(*)`,
        commission: sql<string>`COALESCE(SUM(${forwardCommissionExpr(up.commission)}), 0)`,
      })
      .from(booking)
      .innerJoin(transaction, eq(booking.transaction_id, transaction.id))
      .innerJoin(clientTable, eq(transaction.client_id, clientTable.id))
      .leftJoin(user, eq(user.id, transaction.user_id))
      .leftJoin(up, eq(up.bookingId, booking.id))
      .where(forwardConds(orgId, travelFrom, travelTo))
      .groupBy(transaction.user_id, user.name);
    return rows.map((r) => ({ id: r.id, name: r.name, bookings: num(r.bookings), commission: num(r.commission) }));
  },

  /** The bookings themselves, soonest travel date (= payment date) first. */
  async listBookings(orgId: string, travelFrom: string, travelTo: string): Promise<ForwardBookingRaw[]> {
    const up = upsellTotals();
    const money = bookingMoneyOnce();
    const rows = await db
      .select({
        bookingId: booking.id,
        clientId: clientTable.id,
        transactionId: transaction.id,
        firstName: clientTable.firstName,
        surename: clientTable.surename,
        title: booking.title,
        destination: destinationExpr(),
        travelDate: booking.travel_date,
        operatorName: tour_operator.name,
        commission: forwardCommissionExpr(up.commission),
        sales: forwardSalesExpr(up.sales),
        fullyPaid: fullyPaidExpr(money),
        agentName: user.name,
      })
      .from(booking)
      .innerJoin(transaction, eq(booking.transaction_id, transaction.id))
      .innerJoin(clientTable, eq(transaction.client_id, clientTable.id))
      .leftJoin(tour_operator, eq(tour_operator.id, booking.main_tour_operator_id))
      .leftJoin(bookingDepartureChecks, eq(bookingDepartureChecks.bookingId, booking.id))
      .leftJoin(bookingBalanceState, eq(bookingBalanceState.bookingId, booking.id))
      .leftJoin(user, eq(user.id, transaction.user_id))
      .leftJoin(up, eq(up.bookingId, booking.id))
      .leftJoin(money.join, sql`true`)
      .where(forwardConds(orgId, travelFrom, travelTo))
      .orderBy(
        asc(booking.travel_date),
        asc(sql`lower(${clientTable.firstName} || ' ' || ${clientTable.surename})`),
        asc(booking.id),
      );
    return rows.map((r) => ({
      ...r,
      commission: num(r.commission),
      sales: num(r.sales),
      fullyPaid: r.fullyPaid === true,
    }));
  },

  /**
   * Sum of the org's active shop branches' break-even per calendar month, for year*100+month keys in
   * [fromKey, toKey] (so one query spans two calendar years). Homeworker and inactive branches are left out.
   */
  async getShopBreakEvenTotals(orgId: string, fromKey: number, toKey: number): Promise<BreakEvenTotalRaw[]> {
    const key = sql`(${shopBreakEvenTable.year} * 100 + ${shopBreakEvenTable.month})`;
    const rows = await db
      .select({
        year: shopBreakEvenTable.year,
        month: shopBreakEvenTable.month,
        total: sql<string>`COALESCE(SUM(${shopBreakEvenTable.amount}), 0)`,
      })
      .from(shopBreakEvenTable)
      .innerJoin(branches, eq(branches.id, shopBreakEvenTable.branchId))
      .where(
        and(
          eq(branches.organizationId, orgId),
          eq(branches.branchType, "shop"),
          sql`${branches.isActive} IS NOT FALSE`,
          sql`${key} BETWEEN ${fromKey} AND ${toKey}`,
        ),
      )
      .groupBy(shopBreakEvenTable.year, shopBreakEvenTable.month);
    return rows.map((r) => ({ year: r.year, month: r.month, total: num(r.total) }));
  },

  /**
   * Company (organisation) monthly targets for one calendar year, month number -> amount, resolved exactly as
   * the admin dashboard does (stored business target wins, else shop + homeworker agent targets).
   */
  async getOrgTargetsForYear(orgId: string, year: number): Promise<Map<number, number>> {
    return organizationOverviewRepository.getOrgYearlyTargets(orgId, year);
  },
};

