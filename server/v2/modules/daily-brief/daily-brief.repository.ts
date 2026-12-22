import { and, desc, eq, gte, inArray, lt, sql, type SQL } from "drizzle-orm";
import {
  activityLog,
  booking,
  branches,
  clientTable,
  dailyBriefMeetingTicks,
  enquiry_table,
  quote,
  tasks,
  tickets,
  transaction,
  user as userTable,
} from "@shared/schema";
import { db } from "../../config/database";
import { liveBookingCond, notTestDealCond } from "../../utils/live-booking";
import { totalBookingCommissionExpr } from "../../utils/commission-sql";
import { bookingInWindow, type SqlWindow } from "../organization-overview/organization-overview.sql";
import { branchCond, type BranchFilter } from "../organization-overview/organization-overview-team.repository";
import { clientNameExpr, destinationExpr } from "../departures/departures.sql";
import {
  FEED_ACTIONS,
  type BriefBookingAgent,
  type BriefBranch,
  type BriefDayBooking,
  type BriefFeedRow,
  type BriefLoadCount,
  type BriefOverdueRecord,
  type BriefTickRow,
} from "./daily-brief.types";

/** A `timestamp without time zone` column read as text ("2026-12-10 09:00:00"): the instant it holds, as UTC. */
export function parseUtcTimestamp(value: string): Date {
  const iso = value.includes("T") ? value : value.replace(" ", "T");
  return new Date(/[zZ]|[+-]\d{2}(:?\d{2})?$/.test(iso) ? iso : `${iso}Z`);
}

function displayName(row: { name: string | null; firstName: string | null; lastName: string | null; email: string | null }): string {
  const full = [row.firstName, row.lastName].filter(Boolean).join(" ").trim();
  return full || row.name || row.email || "Agent";
}

export const dailyBriefRepository = {
  /** Active branches of the agency; the scope pills and the scope check both read this. */
  async listBranches(orgId: string): Promise<BriefBranch[]> {
    const rows = await db
      .select({ id: branches.id, name: branches.name, branchType: branches.branchType })
      .from(branches)
      .where(and(eq(branches.organizationId, orgId), eq(branches.isActive, true)));
    return rows
      .map((r) => ({ id: r.id, name: r.name, branchType: (r.branchType === "homeworker" ? "homeworker" : "shop") as BriefBranch["branchType"] }))
      .sort((a, b) => a.name.localeCompare(b.name));
  },

  /**
   * Deals marked lost in the window, per deal owner. A deal counts once even when its enquiry, quote and booking
   * were all marked lost. Counts start from go-live: rows lost before lost_at existed carry no stamp.
   */
  async getLostCounts(orgId: string, window: SqlWindow, branchId?: BranchFilter): Promise<Array<{ agentId: string | null; count: number }>> {
    const from = window.from.toISOString();
    const to = window.to.toISOString();
    // Starts from the lost rows (each table's lost_at index), not from every deal: the UNION is the set of deals with a
    // row lost in the window, then the deal is joined for its owner, agency and branch.
    const rows = await db
      .select({ agentId: transaction.user_id, count: sql<number>`COUNT(*)` })
      .from(transaction)
      .innerJoin(clientTable, eq(transaction.client_id, clientTable.id))
      .where(
        and(
          notTestDealCond(),
          eq(clientTable.orgId, orgId),
          branchCond(transaction.branch_id, branchId),
          sql`${transaction.id} IN (
            SELECT ${enquiry_table.transaction_id} FROM ${enquiry_table} WHERE ${enquiry_table.lost_at} >= ${from} AND ${enquiry_table.lost_at} < ${to} AND ${enquiry_table.deleted_at} IS NULL
            UNION
            SELECT ${quote.transaction_id} FROM ${quote} WHERE ${quote.lost_at} >= ${from} AND ${quote.lost_at} < ${to} AND ${quote.deleted_at} IS NULL AND ${quote.isFreeQuote} IS NOT TRUE AND ${quote.isQuoteCopy} IS NOT TRUE
            UNION
            SELECT ${booking.transaction_id} FROM ${booking} WHERE ${booking.lost_at} >= ${from} AND ${booking.lost_at} < ${to}
          )`,
        ),
      )
      .groupBy(transaction.user_id);
    return rows.map((r) => ({ agentId: r.agentId ?? null, count: Number(r.count ?? 0) }));
  },

  /** The live bookings made in the window with their profit, best first (the morning meeting's wins). */
  async getDayBookings(orgId: string, window: SqlWindow, limit: number, branchId?: BranchFilter): Promise<BriefDayBooking[]> {
    const profit = totalBookingCommissionExpr(booking.id);
    const rows = await db
      .select({
        bookingId: booking.id,
        agentId: transaction.user_id,
        clientName: clientNameExpr(),
        destination: destinationExpr(),
        profit: sql<number>`${profit}`,
      })
      .from(booking)
      .innerJoin(transaction, eq(booking.transaction_id, transaction.id))
      .innerJoin(clientTable, eq(transaction.client_id, clientTable.id))
      .where(and(liveBookingCond(), eq(clientTable.orgId, orgId), bookingInWindow(window), branchCond(transaction.branch_id, branchId)))
      .orderBy(desc(profit))
      .limit(limit);
    return rows.map((r) => ({
      bookingId: r.bookingId,
      agentId: r.agentId ?? null,
      clientName: r.clientName,
      destination: r.destination ?? null,
      profit: Number(r.profit ?? 0),
    }));
  },

  /** Who owns each booking and which branch the deal sits in (departures and payments carry neither). */
  async getBookingAgents(orgId: string, bookingIds: string[]): Promise<BriefBookingAgent[]> {
    if (bookingIds.length === 0) return [];
    const rows = await db
      .select({
        bookingId: booking.id,
        agentId: transaction.user_id,
        branchId: transaction.branch_id,
        name: userTable.name,
        firstName: userTable.firstName,
        lastName: userTable.lastName,
        email: userTable.email,
      })
      .from(booking)
      .innerJoin(transaction, eq(booking.transaction_id, transaction.id))
      .innerJoin(clientTable, eq(transaction.client_id, clientTable.id))
      .leftJoin(userTable, eq(transaction.user_id, userTable.id))
      .where(and(inArray(booking.id, bookingIds), eq(clientTable.orgId, orgId)));
    return rows.map((r) => ({
      bookingId: r.bookingId,
      agentId: r.agentId ?? null,
      agentName: r.agentId ? displayName(r) : null,
      branchId: r.branchId ?? null,
    }));
  },

  /** Open and overdue tasks per person, as they stand at `now` (the `tasks` table, not the legacy `task` table). */
  async getTaskLoad(orgId: string, userIds: string[], now: Date): Promise<BriefLoadCount[]> {
    if (userIds.length === 0) return [];
    const iso = now.toISOString();
    const rows = await db
      .select({
        userId: tasks.userId,
        open: sql<number>`COUNT(*)`,
        overdue: sql<number>`COUNT(*) FILTER (WHERE ${tasks.dueDate} < ${iso})`,
      })
      .from(tasks)
      .where(and(eq(tasks.orgId, orgId), inArray(tasks.userId, userIds), sql`${tasks.completed} IS NOT TRUE`))
      .groupBy(tasks.userId);
    return rows.flatMap((r) => (r.userId ? [{ userId: r.userId, open: Number(r.open), overdue: Number(r.overdue) }] : []));
  },

  /** Open (status not Closed) and overdue tickets per assignee. */
  async getTicketLoad(orgId: string, userIds: string[], now: Date): Promise<BriefLoadCount[]> {
    if (userIds.length === 0) return [];
    const iso = now.toISOString();
    const rows = await db
      .select({
        userId: tickets.assignedTo,
        open: sql<number>`COUNT(*)`,
        overdue: sql<number>`COUNT(*) FILTER (WHERE ${tickets.dueDate} < ${iso})`,
      })
      .from(tickets)
      .where(and(eq(tickets.orgId, orgId), inArray(tickets.assignedTo, userIds), sql`${tickets.status} <> 'Closed'`))
      .groupBy(tickets.assignedTo);
    return rows.flatMap((r) => (r.userId ? [{ userId: r.userId, open: Number(r.open), overdue: Number(r.overdue) }] : []));
  },

  /** The overdue tasks and tickets themselves, most overdue first (capped; the service trims per person). */
  async getOverdueRecords(orgId: string, userIds: string[], now: Date, cap: number): Promise<BriefOverdueRecord[]> {
    if (userIds.length === 0) return [];
    const iso = now.toISOString();
    const [taskRows, ticketRows] = await Promise.all([
      db
        .select({ id: tasks.id, userId: tasks.userId, title: tasks.title, dueDate: tasks.dueDate })
        .from(tasks)
        .where(and(eq(tasks.orgId, orgId), inArray(tasks.userId, userIds), sql`${tasks.completed} IS NOT TRUE`, sql`${tasks.dueDate} < ${iso}`))
        .orderBy(tasks.dueDate)
        .limit(cap),
      db
        .select({ id: tickets.id, userId: tickets.assignedTo, title: tickets.subject, dueDate: sql<string>`${tickets.dueDate}::text` })
        .from(tickets)
        .where(and(eq(tickets.orgId, orgId), inArray(tickets.assignedTo, userIds), sql`${tickets.status} <> 'Closed'`, sql`${tickets.dueDate} < ${iso}`))
        .orderBy(tickets.dueDate)
        .limit(cap),
    ]);
    const out: BriefOverdueRecord[] = [];
    for (const r of taskRows) {
      if (r.userId && r.dueDate) out.push({ id: r.id, kind: "Task", userId: r.userId, title: r.title ?? "Task", dueDate: r.dueDate });
    }
    for (const r of ticketRows) {
      if (r.userId && r.dueDate) out.push({ id: r.id, kind: "Ticket", userId: r.userId, title: r.title, dueDate: parseUtcTimestamp(r.dueDate) });
    }
    return out;
  },

  /** People who signed in during the window (auth.sign_in rows of this agency). */
  async getSignedInUserIds(orgId: string, window: SqlWindow): Promise<string[]> {
    const rows = await db
      .selectDistinct({ userId: activityLog.actorUserId })
      .from(activityLog)
      .where(and(eq(activityLog.orgId, orgId), eq(activityLog.action, "auth.sign_in"), gte(activityLog.createdAt, window.from), lt(activityLog.createdAt, window.to)));
    return rows.flatMap((r) => (r.userId ? [r.userId] : []));
  },

  /**
   * The latest feed-worthy log rows of the window, newest first. `scope` null = anybody in the agency. A scope follows the
   * deal's branch (the rule everywhere on the brief): the branch of the deal the entry is about, where the entry names one
   * (a booking, a deal or an enquiry); otherwise (a quote link names only the client) the actor's roster membership.
   */
  async findFeed(orgId: string, window: SqlWindow, scope: { branchIds: string[]; actorIds: string[] } | null, limit: number): Promise<BriefFeedRow[]> {
    const dealBranch = sql`(CASE ${activityLog.entityType}
      WHEN 'booking' THEN (SELECT ${transaction.branch_id} FROM ${booking} JOIN ${transaction} ON ${transaction.id} = ${booking.transaction_id} WHERE ${booking.id}::text = ${activityLog.entityId})
      WHEN 'deal' THEN (SELECT ${transaction.branch_id} FROM ${transaction} WHERE ${transaction.id}::text = ${activityLog.entityId})
      WHEN 'enquiry' THEN (SELECT ${transaction.branch_id} FROM ${enquiry_table} JOIN ${transaction} ON ${transaction.id} = ${enquiry_table.transaction_id} WHERE ${enquiry_table.id}::text = ${activityLog.entityId})
    END)`;
    const inList = (expr: SQL, ids: string[], cast = "") =>
      ids.length === 0 ? sql`false` : sql`${expr} IN (${sql.join(ids.map((id) => sql`${id}${sql.raw(cast)}`), sql`, `)})`;
    const scopeCond = scope
      ? sql`(${inList(dealBranch, scope.branchIds, "::uuid")} OR (${dealBranch} IS NULL AND ${inList(sql`${activityLog.actorUserId}`, scope.actorIds)}))`
      : undefined;
    const rows = await db
      .select({
        id: activityLog.id,
        action: activityLog.action,
        actorUserId: activityLog.actorUserId,
        actorName: activityLog.actorName,
        entityLabel: activityLog.entityLabel,
        createdAt: activityLog.createdAt,
      })
      .from(activityLog)
      .where(
        and(
          eq(activityLog.orgId, orgId),
          inArray(activityLog.action, [...FEED_ACTIONS]),
          gte(activityLog.createdAt, window.from),
          lt(activityLog.createdAt, window.to),
          // A quote link that was not sent is not a quote going out.
          sql`COALESCE(${activityLog.metadata}->>'outcome', '') <> 'not_sent'`,
          scopeCond,
        ),
      )
      .orderBy(desc(activityLog.createdAt))
      .limit(limit);
    return rows;
  },

  /** Names and photos of people of this agency (deal owners who are not on the sales roster, such as a manager). */
  async getPeople(orgId: string, userIds: string[]): Promise<Array<{ id: string; name: string; avatarUrl: string | null }>> {
    if (userIds.length === 0) return [];
    const rows = await db
      .select({ id: userTable.id, name: userTable.name, firstName: userTable.firstName, lastName: userTable.lastName, email: userTable.email, image: userTable.image })
      .from(userTable)
      .where(and(eq(userTable.orgId, orgId), inArray(userTable.id, userIds)));
    return rows.map((r) => ({ id: r.id, name: displayName(r), avatarUrl: r.image ?? null }));
  },

  async listTicks(orgId: string, briefDate: string): Promise<BriefTickRow[]> {
    const rows = await db
      .select({ pointKey: dailyBriefMeetingTicks.pointKey, name: userTable.name, firstName: userTable.firstName, lastName: userTable.lastName, email: userTable.email })
      .from(dailyBriefMeetingTicks)
      .leftJoin(userTable, eq(dailyBriefMeetingTicks.tickedBy, userTable.id))
      .where(and(eq(dailyBriefMeetingTicks.orgId, orgId), eq(dailyBriefMeetingTicks.briefDate, briefDate)));
    return rows.map((r) => ({ pointKey: r.pointKey, tickedByName: r.email || r.name ? displayName(r) : null }));
  },

  /** Ticks one point; ticking a ticked point changes nothing. */
  async addTick(orgId: string, briefDate: string, pointKey: string, userId: string | null): Promise<void> {
    await db
      .insert(dailyBriefMeetingTicks)
      .values({ orgId, briefDate, pointKey, tickedBy: userId })
      .onConflictDoNothing({ target: [dailyBriefMeetingTicks.orgId, dailyBriefMeetingTicks.briefDate, dailyBriefMeetingTicks.pointKey] });
  },

  async removeTick(orgId: string, briefDate: string, pointKey: string): Promise<void> {
    await db
      .delete(dailyBriefMeetingTicks)
      .where(and(eq(dailyBriefMeetingTicks.orgId, orgId), eq(dailyBriefMeetingTicks.briefDate, briefDate), eq(dailyBriefMeetingTicks.pointKey, pointKey)));
  },
};
