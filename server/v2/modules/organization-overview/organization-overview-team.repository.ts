import { db } from "../../config/database";
import { liveBookingCond, notTestDealCond } from "../../utils/live-booking";
import { booking, booking_upsell, clientTable, enquiry_table, quote, tasks, transaction } from "@shared/schema";
import { and, eq, gte, inArray, isNull, lt, or, sql, type AnyColumn, type SQL } from "drizzle-orm";
import { totalBookingCommissionExpr } from "../../utils/commission-sql";
import { commissionOnce, upsellsOnce } from "../../utils/money-once";
import { quoteStatsConds } from "../../utils/quote-conditions";
import { windowSalesExpr } from "../agent-profile/agent-profile.sql";
import { bookingInWindow, bookingTouchedSinceCond, windowBookingsExpr, windowProfitExpr, type SqlWindow } from "./organization-overview.sql";
import type { HeadlineWindows } from "./organization-overview-windows";
import type {
  AgentActivityCounts,
  AgentBookingCount,
  AgentPeriodTotals,
  HeadlineTotals,
  MonthlyProfitRow,
  WindowProfit,
} from "./organization-overview-team.types";

const quoteActiveCond = sql`(${quote.is_active} IS NULL OR ${quote.is_active} = true)`;

/** Org scope (joined client) + test-deal exclusion + optional branch narrowing (same as the compare reads). */
function scopeCond(orgId: string, branchId?: BranchFilter): SQL | undefined {
  return and(
    notTestDealCond(),
    eq(clientTable.orgId, orgId),
    branchCond(transaction.branch_id, branchId),
  );
}

/** One branch id or a list of them (the Daily Brief's Homeworkers view reads all homeworker branches in one query). */
export type BranchFilter = string | string[];

/** The condition for a branch column; undefined = no narrowing, an empty list matches nothing. */
export function branchCond(column: AnyColumn, filter?: BranchFilter): SQL | undefined {
  if (filter === undefined) return undefined;
  const list = Array.isArray(filter) ? filter : [filter];
  if (list.length === 0) return sql`false`;
  return list.length === 1 ? eq(column, list[0]) : inArray(column, list);
}

function earliest(dates: Date[]): Date {
  return dates.reduce((a, b) => (a < b ? a : b));
}

/**
 * The money of several windows with each booking's commission and upsells read once. A query using `profit` /
 * `sales` must LEFT JOIN both `commissionJoin` and `upsellJoin`.
 */
function windowMoney<K extends string>(windows: Record<K, SqlWindow>) {
  const keys = Object.keys(windows) as K[];
  const booked = commissionOnce();
  const upsells = upsellsOnce(
    Object.fromEntries(keys.map((k) => [k, { start: windows[k].from, end: windows[k].to }])) as Record<K, { start: Date; end: Date }>,
  );
  return {
    commissionJoin: booked.join,
    upsellJoin: upsells.join,
    profit: (k: K) => windowProfitExpr(windows[k], { commission: booked.commission, upsell: upsells.commission(k) }),
    sales: (k: K) => windowSalesExpr(windows[k], upsells.sales(k)),
  };
}

/**
 * Dashboard reads for the admin overview (headline, team sales, trend, activity).
 * Spread into `organizationOverviewRepository`. Money always goes through
 * windowProfitExpr / windowSalesExpr so it reconciles with getStats and agents-performance.
 */
export const organizationOverviewTeamRepository = {
  /** Profit + bookings for every headline window in one query. */
  async getHeadlineTotals(orgId: string, w: HeadlineWindows, branchId?: string): Promise<HeadlineTotals> {
    const money = windowMoney(w);
    const [r] = await db
      .select({
        todayP: money.profit("today"),
        todayB: windowBookingsExpr(w.today),
        todayPrevP: money.profit("todayPrev"),
        todayPrevB: windowBookingsExpr(w.todayPrev),
        weekP: money.profit("week"),
        weekB: windowBookingsExpr(w.week),
        weekPrevP: money.profit("weekPrev"),
        weekPrevB: windowBookingsExpr(w.weekPrev),
        monthP: money.profit("month"),
        monthB: windowBookingsExpr(w.month),
        monthPrevP: money.profit("monthPrev"),
        monthPrevB: windowBookingsExpr(w.monthPrev),
        fullPrevP: money.profit("prevFullMonth"),
        fullPrevB: windowBookingsExpr(w.prevFullMonth),
      })
      .from(booking)
      .innerJoin(transaction, eq(booking.transaction_id, transaction.id))
      .innerJoin(clientTable, eq(transaction.client_id, clientTable.id))
      .leftJoin(money.commissionJoin, sql`true`)
      .leftJoin(money.upsellJoin, sql`true`)
      .where(
        and(
          liveBookingCond(),
          scopeCond(orgId, branchId),
          bookingTouchedSinceCond(earliest([w.todayPrev.from, w.weekPrev.from, w.monthPrev.from, w.prevFullMonth.from])),
        ),
      );
    const pair = (p: unknown, b: unknown): WindowProfit => ({ profit: Number(p ?? 0), bookings: Number(b ?? 0) });
    return {
      today: pair(r?.todayP, r?.todayB),
      todayPrev: pair(r?.todayPrevP, r?.todayPrevB),
      week: pair(r?.weekP, r?.weekB),
      weekPrev: pair(r?.weekPrevP, r?.weekPrevB),
      month: pair(r?.monthP, r?.monthB),
      monthPrev: pair(r?.monthPrevP, r?.monthPrevB),
      prevFullMonth: pair(r?.fullPrevP, r?.fullPrevB),
    };
  },

  /**
   * Profit + bookings for four caller-chosen windows in one query, over one branch, several branches or the whole agency.
   * Same profit and booking expressions as getHeadlineTotals, so the figures reconcile with the dashboard.
   */
  async getWindowTotals(
    orgId: string,
    w: { day: SqlWindow; dayPrev: SqlWindow; last7: SqlWindow; month: SqlWindow },
    branchId?: BranchFilter,
  ): Promise<{ day: WindowProfit; dayPrev: WindowProfit; last7: WindowProfit; month: WindowProfit }> {
    const money = windowMoney(w);
    const [r] = await db
      .select({
        dayP: money.profit("day"),
        dayB: windowBookingsExpr(w.day),
        prevP: money.profit("dayPrev"),
        prevB: windowBookingsExpr(w.dayPrev),
        weekP: money.profit("last7"),
        weekB: windowBookingsExpr(w.last7),
        monthP: money.profit("month"),
        monthB: windowBookingsExpr(w.month),
      })
      .from(booking)
      .innerJoin(transaction, eq(booking.transaction_id, transaction.id))
      .innerJoin(clientTable, eq(transaction.client_id, clientTable.id))
      .leftJoin(money.commissionJoin, sql`true`)
      .leftJoin(money.upsellJoin, sql`true`)
      .where(
        and(
          liveBookingCond(),
          scopeCond(orgId, branchId),
          bookingTouchedSinceCond(earliest([w.dayPrev.from, w.last7.from, w.month.from])),
        ),
      );
    const pair = (p: unknown, b: unknown): WindowProfit => ({ profit: Number(p ?? 0), bookings: Number(b ?? 0) });
    return {
      day: pair(r?.dayP, r?.dayB),
      dayPrev: pair(r?.prevP, r?.prevB),
      last7: pair(r?.weekP, r?.weekB),
      month: pair(r?.monthP, r?.monthB),
    };
  },

  /** Profit, sales and bookings per deal owner for today / week / month (null owner = unowned deals). */
  async getAgentPeriodTotals(
    orgId: string,
    w: { today: SqlWindow; week: SqlWindow; month: SqlWindow },
    branchId?: string,
  ): Promise<AgentPeriodTotals[]> {
    const money = windowMoney(w);
    const rows = await db
      .select({
        agentId: transaction.user_id,
        todayP: money.profit("today"),
        todayS: money.sales("today"),
        todayB: windowBookingsExpr(w.today),
        weekP: money.profit("week"),
        weekS: money.sales("week"),
        weekB: windowBookingsExpr(w.week),
        monthP: money.profit("month"),
        monthS: money.sales("month"),
        monthB: windowBookingsExpr(w.month),
      })
      .from(booking)
      .innerJoin(transaction, eq(booking.transaction_id, transaction.id))
      .innerJoin(clientTable, eq(transaction.client_id, clientTable.id))
      .leftJoin(money.commissionJoin, sql`true`)
      .leftJoin(money.upsellJoin, sql`true`)
      .where(
        and(
          liveBookingCond(),
          scopeCond(orgId, branchId),
          bookingTouchedSinceCond(earliest([w.today.from, w.week.from, w.month.from])),
        ),
      )
      .groupBy(transaction.user_id);
    return rows.map((r) => ({
      agentId: r.agentId ?? null,
      today: { profit: Number(r.todayP ?? 0), sales: Number(r.todayS ?? 0), bookings: Number(r.todayB ?? 0) },
      week: { profit: Number(r.weekP ?? 0), sales: Number(r.weekS ?? 0), bookings: Number(r.weekB ?? 0) },
      month: { profit: Number(r.monthP ?? 0), sales: Number(r.monthS ?? 0), bookings: Number(r.monthB ?? 0) },
    }));
  },

  /** Bookings created in one window per deal owner (one light query; no profit expressions). */
  async getAgentBookingCounts(orgId: string, window: SqlWindow, branchId?: BranchFilter): Promise<AgentBookingCount[]> {
    const rows = await db
      .select({ agentId: transaction.user_id, bookings: sql<number>`COUNT(*)` })
      .from(booking)
      .innerJoin(transaction, eq(booking.transaction_id, transaction.id))
      .innerJoin(clientTable, eq(transaction.client_id, clientTable.id))
      .where(and(liveBookingCond(), scopeCond(orgId, branchId), bookingInWindow(window)))
      .groupBy(transaction.user_id);
    return rows.map((r) => ({ agentId: r.agentId ?? null, bookings: Number(r.bookings ?? 0) }));
  },

  /**
   * Profit by London month over [from, to): booking commission by the booking's month
   * plus active upsell commission by the upsell's month - the same two queries as the year trend.
   */
  async getMonthlyProfit(orgId: string, range: SqlWindow, branchId?: string): Promise<MonthlyProfitRow[]> {
    const bookingMonth = sql`DATE_TRUNC('month', ${booking.date_created} AT TIME ZONE 'Europe/London')`;
    const upsellMonth = sql`DATE_TRUNC('month', ${booking_upsell.added_at} AT TIME ZONE 'Europe/London')`;
    const [bookingRows, upsellRows] = await Promise.all([
      db
        .select({
          month: sql<string>`TO_CHAR(${bookingMonth}, 'YYYY-MM')`,
          commission: sql<number>`COALESCE(SUM(${totalBookingCommissionExpr(booking.id)}), 0)`,
          bookings: sql<number>`COUNT(*)`,
        })
        .from(booking)
        .innerJoin(transaction, eq(booking.transaction_id, transaction.id))
        .innerJoin(clientTable, eq(transaction.client_id, clientTable.id))
        .where(
          and(
            gte(booking.date_created, range.from),
            lt(booking.date_created, range.to),
            liveBookingCond(),
            scopeCond(orgId, branchId),
          ),
        )
        .groupBy(bookingMonth),
      db
        .select({
          month: sql<string>`TO_CHAR(${upsellMonth}, 'YYYY-MM')`,
          commission: sql<number>`COALESCE(SUM(CAST(${booking_upsell.commission} AS DECIMAL)), 0)`,
        })
        .from(booking_upsell)
        .innerJoin(booking, eq(booking_upsell.booking_id, booking.id))
        .innerJoin(transaction, eq(booking.transaction_id, transaction.id))
        .innerJoin(clientTable, eq(transaction.client_id, clientTable.id))
        .where(
          and(
            sql`${booking_upsell.is_active} = true`,
            gte(booking_upsell.added_at, range.from),
            lt(booking_upsell.added_at, range.to),
            liveBookingCond(),
            scopeCond(orgId, branchId),
          ),
        )
        .groupBy(upsellMonth),
    ]);
    const byMonth = new Map<string, MonthlyProfitRow>();
    for (const r of bookingRows) {
      byMonth.set(String(r.month), { month: String(r.month), commission: Number(r.commission), bookings: Number(r.bookings) });
    }
    for (const u of upsellRows) {
      const key = String(u.month);
      const existing = byMonth.get(key) ?? { month: key, commission: 0, bookings: 0 };
      existing.commission += Number(u.commission);
      byMonth.set(key, existing);
    }
    return Array.from(byMonth.values());
  },

  /**
   * Enquiries created (funnel rules), quotes sent (quote_sent_at, countable quotes) and
   * follow-ups completed (tasks table) per owner in [from, to). Owners are transaction.user_id
   * for enquiries and quotes, tasks.user_id for follow-ups.
   */
  async getActivityCounts(
    orgId: string,
    range: SqlWindow,
    branchId?: BranchFilter,
    /** The roster's user ids; in a branch view they also claim that branch's unstamped (null branch) tasks. */
    rosterUserIds: string[] = [],
  ): Promise<AgentActivityCounts[]> {
    // A completed task with no branch stamp still belongs to the branch when its user is on that branch's roster.
    const taskInBranch = branchCond(tasks.branchId, branchId);
    const taskBranchCond = !taskInBranch
      ? undefined
      : rosterUserIds.length > 0
        ? or(taskInBranch, and(isNull(tasks.branchId), inArray(tasks.userId, rosterUserIds)))
        : taskInBranch;
    const [enquiryRows, quoteRows, taskRows] = await Promise.all([
      db
        .select({ agentId: transaction.user_id, count: sql<number>`COUNT(*)` })
        .from(enquiry_table)
        .innerJoin(transaction, eq(enquiry_table.transaction_id, transaction.id))
        .innerJoin(clientTable, eq(transaction.client_id, clientTable.id))
        .where(
          and(
            gte(enquiry_table.date_created, range.from),
            lt(enquiry_table.date_created, range.to),
            sql`(${enquiry_table.is_active} IS NULL OR ${enquiry_table.is_active} = true)`,
            isNull(enquiry_table.deleted_at),
            scopeCond(orgId, branchId),
          ),
        )
        .groupBy(transaction.user_id),
      db
        .select({ agentId: transaction.user_id, count: sql<number>`COUNT(*)` })
        .from(quote)
        .innerJoin(transaction, eq(quote.transaction_id, transaction.id))
        .innerJoin(clientTable, eq(transaction.client_id, clientTable.id))
        .where(
          and(
            gte(quote.quote_sent_at, range.from),
            lt(quote.quote_sent_at, range.to),
            isNull(quote.deleted_at),
            quoteActiveCond,
            ...quoteStatsConds(),
            eq(transaction.is_active, true),
            scopeCond(orgId, branchId),
          ),
        )
        .groupBy(transaction.user_id),
      db
        .select({ agentId: tasks.userId, count: sql<number>`COUNT(*)` })
        .from(tasks)
        .where(
          and(
            eq(tasks.orgId, orgId),
            taskBranchCond,
            eq(tasks.completed, true),
            gte(tasks.completedAt, range.from),
            lt(tasks.completedAt, range.to),
          ),
        )
        .groupBy(tasks.userId),
    ]);

    const byAgent = new Map<string, AgentActivityCounts>();
    const slot = (id: string): AgentActivityCounts => {
      const existing = byAgent.get(id) ?? { agentId: id, enquiries: 0, quotesSent: 0, followUpsDone: 0 };
      byAgent.set(id, existing);
      return existing;
    };
    for (const r of enquiryRows) if (r.agentId) slot(r.agentId).enquiries = Number(r.count);
    for (const r of quoteRows) if (r.agentId) slot(r.agentId).quotesSent = Number(r.count);
    for (const r of taskRows) if (r.agentId) slot(r.agentId).followUpsDone = Number(r.count);
    return Array.from(byAgent.values());
  },
};
