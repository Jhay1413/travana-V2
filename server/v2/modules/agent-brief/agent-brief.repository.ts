import { and, asc, eq, gte, inArray, isNull, lt, sql } from "drizzle-orm";
import {
  activityLog,
  agentBriefNotes,
  agentTargetTable,
  booking,
  bookingBalanceState,
  bookingDepartureChecks,
  branches,
  clientTable,
  destination,
  enquiry_destination,
  enquiry_table,
  org_tour_operator,
  quote,
  quoteCustomerActionsTable,
  quoteViewsTable,
  tasks,
  tickets,
  transaction,
  user as userTable,
} from "@shared/schema";
import { db } from "../../config/database";
import { liveBookingCond, liveBookingConds, notTestDealCond } from "../../utils/live-booking";
import { totalBookingCommissionExpr, totalQuoteCommissionExpr } from "../../utils/commission-sql";
import { quoteStatsConds } from "../../utils/quote-conditions";
import { clientNameExpr } from "../departures/departures.sql";
import { bookingInWindow } from "../organization-overview/organization-overview.sql";
import { bookingPaidPenceExpr, bookingTotalPenceExpr, effectiveDueDateExpr, legacyTickExpr, pgInt, ymdText } from "../balances/balances.sql";
import { parseUtcTimestamp } from "../daily-brief/daily-brief.repository";
import type {
  BookingRow,
  BriefWindow,
  EnquiryRow,
  DayAggregates,
  LostRow,
  NoteRow,
  OpenTaskRow,
  OpenTicketRow,
  QuoteRow,
} from "./agent-brief.types";

const quoteActiveCond = sql`(${quote.is_active} IS NULL OR ${quote.is_active} = true)`;

/** The deal belongs to this agency (through its client), is not a test, and is owned by the person. */
function ownDealConds(orgId: string, userId: string) {
  return [eq(clientTable.orgId, orgId), notTestDealCond(), eq(transaction.user_id, userId)];
}

/**
 * Reads for the Agent brief. Every query starts from the agency (the deal's client, the task/ticket/log org) and is
 * narrowed to ONE person, so a person of another agency can never be read. Message text is never selected.
 */
export const agentBriefRepository = {
  /** Enquiries created in the window by the deal owner (same rule as the Daily Brief's "New enquiries" count). */
  async listEnquiries(orgId: string, userId: string, w: BriefWindow, now: Date, limit: number): Promise<EnquiryRow[]> {
    const rows = await db
      .select({
        id: enquiry_table.id,
        at: enquiry_table.date_created,
        clientName: clientNameExpr(),
        title: enquiry_table.title,
        destination: sql<string | null>`(SELECT ${destination.name} FROM ${enquiry_destination} JOIN ${destination} ON ${destination.id} = ${enquiry_destination.destination_id} WHERE ${enquiry_destination.enquiry_id} = ${enquiry_table.id} LIMIT 1)`,
        leadSource: sql<string | null>`${transaction.lead_source}::text`,
        stage: sql<string | null>`${enquiry_table.status}::text`,
        lostAt: enquiry_table.lost_at,
        hasBooking: sql<boolean>`EXISTS (SELECT 1 FROM ${booking} WHERE ${booking.transaction_id} = ${transaction.id} AND ${liveBookingCond()})`,
        hasQuote: sql<boolean>`EXISTS (SELECT 1 FROM ${quote} WHERE ${quote.transaction_id} = ${transaction.id} AND ${quote.deleted_at} IS NULL AND ${quote.isFreeQuote} IS NOT TRUE AND ${quote.isQuoteCopy} IS NOT TRUE)`,
        callBackDue: sql<boolean>`EXISTS (SELECT 1 FROM ${tasks} WHERE ${tasks.entityType} = 'enquiry' AND ${tasks.entityId} = ${enquiry_table.id}::text AND ${tasks.completed} IS NOT TRUE AND ${tasks.dueDate} < ${now.toISOString()})`,
      })
      .from(enquiry_table)
      .innerJoin(transaction, eq(enquiry_table.transaction_id, transaction.id))
      .innerJoin(clientTable, eq(transaction.client_id, clientTable.id))
      .where(
        and(
          gte(enquiry_table.date_created, w.from),
          lt(enquiry_table.date_created, w.to),
          sql`(${enquiry_table.is_active} IS NULL OR ${enquiry_table.is_active} = true)`,
          isNull(enquiry_table.deleted_at),
          ...ownDealConds(orgId, userId),
        ),
      )
      .orderBy(asc(enquiry_table.date_created))
      .limit(limit);
    return rows.map((r) => ({
      id: r.id,
      at: r.at ?? w.from,
      clientName: r.clientName,
      title: r.title ?? null,
      destination: r.destination ?? null,
      leadSource: r.leadSource ?? null,
      lost: r.lostAt !== null || r.stage === "LOST",
      hasBooking: r.hasBooking === true,
      hasQuote: r.hasQuote === true,
      callBackDue: r.callBackDue === true,
      stage: r.stage ?? null,
    }));
  },

  /** Quotes sent in the window (quote_sent_at), same rule as the Daily Brief's "Quotes sent" count. */
  async listQuotes(orgId: string, userId: string, w: BriefWindow, limit: number): Promise<QuoteRow[]> {
    const rows = await db
      .select({
        id: quote.id,
        at: quote.quote_sent_at,
        clientName: clientNameExpr(),
        title: quote.title,
        nights: quote.num_of_nights,
        price: sql<string>`COALESCE(CAST(${quote.sales_price} AS DECIMAL), 0)`,
        profit: sql<string>`${totalQuoteCommissionExpr(quote.id)}`,
        accepted: sql<boolean>`(${quote.accepted_at} IS NOT NULL OR EXISTS (SELECT 1 FROM ${quoteCustomerActionsTable} WHERE ${quoteCustomerActionsTable.quoteId} = ${quote.id} AND ${quoteCustomerActionsTable.actionType} = 'accepted'))`,
        viewed: sql<boolean>`EXISTS (SELECT 1 FROM ${quoteViewsTable} WHERE ${quoteViewsTable.quoteId} = ${quote.id})`,
      })
      .from(quote)
      .innerJoin(transaction, eq(quote.transaction_id, transaction.id))
      .innerJoin(clientTable, eq(transaction.client_id, clientTable.id))
      .where(
        and(
          gte(quote.quote_sent_at, w.from),
          lt(quote.quote_sent_at, w.to),
          isNull(quote.deleted_at),
          quoteActiveCond,
          ...quoteStatsConds(),
          eq(transaction.is_active, true),
          ...ownDealConds(orgId, userId),
        ),
      )
      .orderBy(asc(quote.quote_sent_at))
      .limit(limit);
    return rows.map((r) => ({
      id: r.id,
      at: r.at ?? w.from,
      clientName: r.clientName,
      title: r.title ?? null,
      nights: r.nights ?? null,
      price: Number(r.price ?? 0),
      profit: Number(r.profit ?? 0),
      accepted: r.accepted === true,
      viewed: r.viewed === true,
    }));
  },

  /** Live bookings made in the window, with the money and due date the Balances page uses. */
  async listBookings(orgId: string, userId: string, w: BriefWindow, limit: number): Promise<BookingRow[]> {
    const rows = await db
      .select({
        id: booking.id,
        at: booking.date_created,
        clientName: clientNameExpr(),
        title: booking.title,
        nights: booking.num_of_nights,
        price: sql<string>`COALESCE(CAST(${booking.sales_price} AS DECIMAL), 0)`,
        profit: sql<string>`${totalBookingCommissionExpr(booking.id)}`,
        totalPence: sql<string>`${pgInt(bookingTotalPenceExpr())}`,
        paidPence: sql<string>`${pgInt(bookingPaidPenceExpr())}`,
        legacyTick: legacyTickExpr(),
        dueDate: ymdText(effectiveDueDateExpr()),
      })
      .from(booking)
      .innerJoin(transaction, eq(booking.transaction_id, transaction.id))
      .innerJoin(clientTable, eq(transaction.client_id, clientTable.id))
      .leftJoin(bookingDepartureChecks, eq(bookingDepartureChecks.bookingId, booking.id))
      .leftJoin(bookingBalanceState, eq(bookingBalanceState.bookingId, booking.id))
      .leftJoin(
        org_tour_operator,
        and(eq(org_tour_operator.tour_operator_id, booking.main_tour_operator_id), eq(org_tour_operator.org_id, clientTable.orgId)),
      )
      .where(and(...liveBookingConds(), bookingInWindow(w), eq(clientTable.orgId, orgId), eq(transaction.user_id, userId)))
      .orderBy(asc(booking.date_created))
      .limit(limit);
    return rows.map((r) => ({
      id: r.id,
      at: r.at ?? w.from,
      clientName: r.clientName,
      title: r.title ?? null,
      nights: r.nights ?? null,
      price: Number(r.price ?? 0),
      profit: Number(r.profit ?? 0),
      totalPence: Number(r.totalPence ?? 0),
      paidPence: Number(r.paidPence ?? 0),
      legacyTick: r.legacyTick === true,
      dueDate: r.dueDate,
    }));
  },

  /** Deals marked lost in the window: one row per lost enquiry, quote or booking (the math keeps each deal once). */
  async listLost(orgId: string, userId: string, w: BriefWindow, limit: number): Promise<LostRow[]> {
    const [enquiries, quotes, bookings] = await Promise.all([
      db
        .select({ id: transaction.id, at: enquiry_table.lost_at, clientName: clientNameExpr(), title: enquiry_table.title })
        .from(enquiry_table)
        .innerJoin(transaction, eq(enquiry_table.transaction_id, transaction.id))
        .innerJoin(clientTable, eq(transaction.client_id, clientTable.id))
        .where(and(gte(enquiry_table.lost_at, w.from), lt(enquiry_table.lost_at, w.to), isNull(enquiry_table.deleted_at), ...ownDealConds(orgId, userId)))
        .limit(limit),
      db
        .select({ id: transaction.id, at: quote.lost_at, clientName: clientNameExpr(), title: quote.title })
        .from(quote)
        .innerJoin(transaction, eq(quote.transaction_id, transaction.id))
        .innerJoin(clientTable, eq(transaction.client_id, clientTable.id))
        .where(
          and(
            gte(quote.lost_at, w.from),
            lt(quote.lost_at, w.to),
            isNull(quote.deleted_at),
            sql`${quote.isFreeQuote} IS NOT TRUE`,
            sql`${quote.isQuoteCopy} IS NOT TRUE`,
            ...ownDealConds(orgId, userId),
          ),
        )
        .limit(limit),
      db
        .select({ id: transaction.id, at: booking.lost_at, clientName: clientNameExpr(), title: booking.title })
        .from(booking)
        .innerJoin(transaction, eq(booking.transaction_id, transaction.id))
        .innerJoin(clientTable, eq(transaction.client_id, clientTable.id))
        .where(and(gte(booking.lost_at, w.from), lt(booking.lost_at, w.to), ...ownDealConds(orgId, userId)))
        .limit(limit),
    ]);
    const tag = (kind: LostRow["kind"], rows: Array<{ id: string; at: Date | null; clientName: string; title: string | null }>): LostRow[] =>
      rows.flatMap((r) => (r.at ? [{ id: r.id, at: r.at, clientName: r.clientName, kind, title: r.title ?? null }] : []));
    return [...tag("Enquiry", enquiries), ...tag("Quote", quotes), ...tag("Booking", bookings)];
  },

  /**
   * Messages sent from Travana by the person in the window, counted in SQL from the activity log (never any text):
   * one per email or inbox reply (WhatsApp quote links are already one inbox reply), the number sent for a text-message
   * send, and one per quote link sent by SMS that really went out (a "fallback" is not a send).
   */
  async countMessagesSent(orgId: string, userId: string, w: BriefWindow): Promise<number> {
    const channel = sql`${activityLog.metadata}->>'channel'`;
    const [row] = await db
      .select({
        total: sql<string>`COALESCE(SUM(CASE
          WHEN ${activityLog.action} = 'message.quote_link' THEN (CASE WHEN ${channel} = 'sms' AND ${activityLog.metadata}->>'outcome' = 'sent' THEN 1 ELSE 0 END)
          WHEN ${channel} = 'sms' THEN (CASE WHEN ${activityLog.metadata}->>'sent' ~ '^[0-9]+$' THEN (${activityLog.metadata}->>'sent')::int ELSE 0 END)
          ELSE 1 END), 0)`,
      })
      .from(activityLog)
      .where(
        and(
          eq(activityLog.orgId, orgId),
          eq(activityLog.actorUserId, userId),
          inArray(activityLog.action, ["message.send", "message.quote_link"]),
          gte(activityLog.createdAt, w.from),
          lt(activityLog.createdAt, w.to),
        ),
      );
    return Number(row?.total ?? 0);
  },

  /**
   * The day's money and sources over ALL of the person's quotes, bookings and enquiries (the lists are capped, these
   * figures are not): quoted value and profit, booked value, and the distinct known "came in by" channels.
   */
  async getDayAggregates(orgId: string, userId: string, w: BriefWindow): Promise<DayAggregates> {
    const [[quotes], [bookings], sources] = await Promise.all([
      db
        .select({
          value: sql<string>`COALESCE(SUM(CAST(${quote.sales_price} AS DECIMAL)), 0)`,
          profit: sql<string>`COALESCE(SUM(${totalQuoteCommissionExpr(quote.id)}), 0)`,
        })
        .from(quote)
        .innerJoin(transaction, eq(quote.transaction_id, transaction.id))
        .innerJoin(clientTable, eq(transaction.client_id, clientTable.id))
        .where(
          and(
            gte(quote.quote_sent_at, w.from),
            lt(quote.quote_sent_at, w.to),
            isNull(quote.deleted_at),
            quoteActiveCond,
            ...quoteStatsConds(),
            eq(transaction.is_active, true),
            ...ownDealConds(orgId, userId),
          ),
        ),
      db
        .select({ value: sql<string>`COALESCE(SUM(CAST(${booking.sales_price} AS DECIMAL)), 0)` })
        .from(booking)
        .innerJoin(transaction, eq(booking.transaction_id, transaction.id))
        .innerJoin(clientTable, eq(transaction.client_id, clientTable.id))
        .where(and(...liveBookingConds(), bookingInWindow(w), eq(clientTable.orgId, orgId), eq(transaction.user_id, userId))),
      db
        .selectDistinct({ source: sql<string | null>`${transaction.lead_source}::text` })
        .from(enquiry_table)
        .innerJoin(transaction, eq(enquiry_table.transaction_id, transaction.id))
        .innerJoin(clientTable, eq(transaction.client_id, clientTable.id))
        .where(
          and(
            gte(enquiry_table.date_created, w.from),
            lt(enquiry_table.date_created, w.to),
            sql`(${enquiry_table.is_active} IS NULL OR ${enquiry_table.is_active} = true)`,
            isNull(enquiry_table.deleted_at),
            ...ownDealConds(orgId, userId),
          ),
        ),
    ]);
    return {
      quotedValue: Number(quotes?.value ?? 0),
      quotedProfit: Number(quotes?.profit ?? 0),
      bookedValue: Number(bookings?.value ?? 0),
      enquirySources: sources.flatMap((s) => (s.source ? [s.source] : [])),
    };
  },

  /** The person's open tasks, most overdue first (undated last). */
  async listOpenTasks(orgId: string, userId: string, limit: number): Promise<OpenTaskRow[]> {
    const rows = await db
      .select({ id: tasks.id, title: tasks.title, dueDate: tasks.dueDate })
      .from(tasks)
      .where(and(eq(tasks.orgId, orgId), eq(tasks.userId, userId), sql`${tasks.completed} IS NOT TRUE`))
      .orderBy(sql`${tasks.dueDate} ASC NULLS LAST`)
      .limit(limit);
    return rows.map((r) => ({ id: r.id, title: r.title?.trim() || "Task", dueAt: r.dueDate ?? null }));
  },

  /** Tickets assigned to the person that are not Closed, most overdue first (undated last). */
  async listOpenTickets(orgId: string, userId: string, limit: number): Promise<OpenTicketRow[]> {
    const rows = await db
      .select({ id: tickets.id, title: tickets.subject, status: tickets.status, dueDate: sql<string | null>`${tickets.dueDate}::text`, createdAt: tickets.createdAt })
      .from(tickets)
      .where(and(eq(tickets.orgId, orgId), eq(tickets.assignedTo, userId), sql`${tickets.status} <> 'Closed'`))
      .orderBy(sql`${tickets.dueDate} ASC NULLS LAST`)
      .limit(limit);
    return rows.map((r) => ({ id: r.id, title: r.title, status: r.status, dueAt: r.dueDate ? parseUtcTimestamp(r.dueDate) : null, openedAt: r.createdAt ?? null }));
  },

  /** The person's profit target for one month, summed over the branches they have a target row in (0 = unset). */
  async getMonthTarget(orgId: string, userId: string, year: number, month: number): Promise<number> {
    const [row] = await db
      .select({ total: sql<string>`COALESCE(SUM(${agentTargetTable.targetAmount}), 0)` })
      .from(agentTargetTable)
      .innerJoin(branches, eq(branches.id, agentTargetTable.branchId))
      .where(and(eq(branches.organizationId, orgId), eq(agentTargetTable.userId, userId), eq(agentTargetTable.year, year), eq(agentTargetTable.month, month)));
    return Number(row?.total ?? 0);
  },

  // ── the running 1-to-1 note ──

  async getNote(orgId: string, subjectUserId: string): Promise<NoteRow | null> {
    const [row] = await db
      .select({ body: agentBriefNotes.body, updatedAt: agentBriefNotes.updatedAt, name: userTable.name, firstName: userTable.firstName, lastName: userTable.lastName, email: userTable.email })
      .from(agentBriefNotes)
      .leftJoin(userTable, eq(agentBriefNotes.updatedBy, userTable.id))
      .where(and(eq(agentBriefNotes.orgId, orgId), eq(agentBriefNotes.subjectUserId, subjectUserId)))
      .limit(1);
    if (!row) return null;
    const full = [row.firstName, row.lastName].filter(Boolean).join(" ").trim();
    return { body: row.body, updatedAt: row.updatedAt, updatedByName: full || row.name || row.email || null };
  },

  /** One note per person per agency: the second save replaces the first. */
  async upsertNote(orgId: string, subjectUserId: string, body: string, updatedBy: string | null): Promise<void> {
    await db
      .insert(agentBriefNotes)
      .values({ orgId, subjectUserId, body, updatedBy })
      .onConflictDoUpdate({
        target: [agentBriefNotes.orgId, agentBriefNotes.subjectUserId],
        set: { body, updatedBy, updatedAt: sql`now()` },
      });
  },
};
