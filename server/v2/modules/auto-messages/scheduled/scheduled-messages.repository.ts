import { and, asc, eq, exists, gt, gte, inArray, isNotNull, isNull, lt, not, notInArray, or, sql, type SQL } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { db } from "../../../config/database";
import {
  autoMessageRules,
  autoMessageSends,
  booking as bookingTable,
  branches,
  clientTable,
  organization,
  quote as quoteTable,
  quoteLinkExpiry,
  quoteViewsTable,
  transaction as transactionTable,
  userOrgRoles,
  type AutoMessageRule,
} from "@shared/schema";
import { liveBookingConds, noLiveBookingOnDealCond, notTestDealCond } from "../../../utils/live-booking";
import { isUndefinedTable } from "../auto-messages.repository";
import type {
  BirthdayCandidate,
  BirthdayQuery,
  BookingCandidate,
  DayRangeQuery,
  LedgerSubject,
  QuoteCandidate,
  ScheduledKey,
} from "./scheduled-messages.types";
import { birthdayMonthDaysFor, ukDayBounds } from "./scheduled-messages.dates";

// Repository: database access for the daily scheduled sweep. Every selector is scoped by org_id and leaves out the
// people who must never be messaged (deleted or merged clients, opted-out, no phone, handled by a homeworker, test
// deals). A selector or ledger read that fails (including a missing table) THROWS: the caller sends nothing.
// Only reading the rules treats a missing table as "no rules", which also means nothing is sent.

// ── shared conditions ──

/** Client rows the sweep may message: this agency's, not deleted, not merged, opted in, with a phone number. */
function reachableClient(orgId: string): SQL[] {
  return [
    eq(clientTable.orgId, orgId),
    isNull(clientTable.deletedAt),
    eq(clientTable.status, "active"),
    isNull(clientTable.mergedIntoId),
    // The existing opt-in flag (client_table.sms_opt_in) the other automatic messages use. Default true; false = opted out.
    eq(clientTable.smsOptIn, true),
    sql`regexp_replace(coalesce(${clientTable.phoneNumber}, ''), '\\D', '', 'g') <> ''`,
  ];
}

/** Not handled by a homeworker: by the client's branch / creator, nor (when a deal is joined) the deal's branch / owner. */
function notHomeworkerHandled(orgId: string, withDeal: boolean): SQL[] {
  const branchMatch = withDeal
    ? or(eq(branches.id, clientTable.branchId), eq(branches.id, transactionTable.branch_id))
    : eq(branches.id, clientTable.branchId);
  const userMatch = withDeal
    ? or(eq(userOrgRoles.userId, clientTable.createdBy), eq(userOrgRoles.userId, transactionTable.user_id))
    : eq(userOrgRoles.userId, clientTable.createdBy);
  return [
    not(
      exists(
        db
          .select({ x: sql`1` })
          .from(branches)
          .where(and(eq(branches.organizationId, orgId), eq(branches.branchType, "homeworker"), branchMatch)),
      ),
    ),
    not(
      exists(
        db
          .select({ x: sql`1` })
          .from(userOrgRoles)
          .where(and(eq(userOrgRoles.orgId, orgId), eq(userOrgRoles.role, "homeworker"), userMatch)),
      ),
    ),
  ];
}

function notInLedger(orgId: string, purpose: ScheduledKey, subjectType: LedgerSubject, subjectId: SQL, periodKey: string): SQL {
  return not(
    exists(
      db
        .select({ x: sql`1` })
        .from(autoMessageSends)
        .where(
          and(
            eq(autoMessageSends.orgId, orgId),
            eq(autoMessageSends.purpose, purpose),
            eq(autoMessageSends.subjectType, subjectType),
            eq(autoMessageSends.subjectId, subjectId),
            eq(autoMessageSends.periodKey, periodKey),
          ),
        ),
    ),
  );
}

const laterQuote = alias(quoteTable, "later_quote");

/**
 * The quote follow-up selector. The link end date lives in quote_link_expiry and is read as a scalar subquery; with
 * `withExpiry` false (that table is not in the database yet) every link counts as open.
 */
async function selectQuoteFollowUps(q: DayRangeQuery, withExpiry: boolean): Promise<QuoteCandidate[]> {
  const from = ukDayBounds(q.fromDay).start;
  const to = ukDayBounds(q.toDay).end;
  const expiry = withExpiry
    ? sql<Date | null>`(${db.select({ v: quoteLinkExpiry.validUntil }).from(quoteLinkExpiry).where(eq(quoteLinkExpiry.quoteId, quoteTable.id))})`
    : sql<Date | null>`null::timestamptz`;
  const rows = await db
    .select({
      quoteId: quoteTable.id,
      transactionId: quoteTable.transaction_id,
      destination: quoteTable.title,
      travelDate: quoteTable.travel_date,
      token: quoteTable.quote_token,
      sentAt: quoteTable.quote_sent_at,
      linkValidUntil: expiry.mapWith((v: string | Date | null) => (v === null ? null : new Date(v))),
      clientId: clientTable.id,
      firstName: clientTable.firstName,
      surename: clientTable.surename,
      clientStatus: clientTable.status,
      ownerUserId: transactionTable.user_id,
      ownerBranchId: transactionTable.branch_id,
    })
    .from(quoteTable)
    .innerJoin(transactionTable, eq(quoteTable.transaction_id, transactionTable.id))
    .innerJoin(clientTable, eq(clientTable.id, transactionTable.client_id))
    .where(
      and(
        ...reachableClient(q.orgId),
        ...notHomeworkerHandled(q.orgId, true),
        isNotNull(quoteTable.quote_sent_at),
        isNotNull(quoteTable.quote_token),
        gte(quoteTable.quote_sent_at, from),
        lt(quoteTable.quote_sent_at, to),
        // Still a quote: the deal sits at the quote stage, is live and is a real deal.
        eq(transactionTable.status, "on_quote"),
        eq(transactionTable.is_active, true),
        notTestDealCond(),
        noLiveBookingOnDealCond(),
        sql`${quoteTable.is_active} IS NOT FALSE`,
        isNull(quoteTable.deleted_at),
        isNull(quoteTable.accepted_at),
        or(isNull(quoteTable.quote_status), notInArray(quoteTable.quote_status, ["lost", "archived"])),
        // The link still opens (a quote whose link has ended cannot be followed up with that link).
        or(sql`${expiry} IS NULL`, sql`${expiry} > ${q.now}`),
        // Nobody has opened it since it was sent.
        not(exists(db.select({ x: sql`1` }).from(quoteViewsTable).where(and(eq(quoteViewsTable.quoteId, quoteTable.id), gte(quoteViewsTable.viewedAt, quoteTable.quote_sent_at))))),
        // A newer quote on the same deal is the one to follow up, not this one.
        not(
          exists(
            db
              .select({ x: sql`1` })
              .from(laterQuote)
              .where(and(eq(laterQuote.transaction_id, quoteTable.transaction_id), gt(laterQuote.quote_sent_at, quoteTable.quote_sent_at), sql`${laterQuote.is_active} IS NOT FALSE`, isNull(laterQuote.deleted_at))),
          ),
        ),
        notInLedger(q.orgId, "quote_follow_up", "quote", sql`${quoteTable.id}::text`, "once"),
      ),
    )
    .orderBy(asc(quoteTable.quote_sent_at), asc(quoteTable.id))
    .limit(q.limit ?? 5000);
  return rows
    .filter((r): r is typeof r & { sentAt: Date } => r.sentAt !== null)
    .map((r) => ({ kind: "quote" as const, orgId: q.orgId, ...r, clientStatus: r.clientStatus }));
}

export const scheduledMessagesRepository = {
  // ── rules ──

  /** Every ENABLED rule of this message, of agencies that are not suspended. A missing table reads as no rules. */
  async listEnabledRules(purpose: ScheduledKey): Promise<AutoMessageRule[]> {
    try {
      const rows = await db
        .select({ rule: autoMessageRules })
        .from(autoMessageRules)
        .innerJoin(organization, eq(organization.id, autoMessageRules.orgId))
        .where(and(eq(autoMessageRules.purpose, purpose), eq(autoMessageRules.enabled, true), eq(organization.isActive, true)));
      return rows.map((r) => r.rule);
    } catch (err) {
      if (isUndefinedTable(err)) return [];
      throw err;
    }
  },

  // ── dedupe ledger (strict: a missing table throws, so nothing is sent without a working ledger) ──

  async hasLedgerRow(input: { orgId: string; purpose: ScheduledKey; subjectType: LedgerSubject; subjectId: string; periodKey: string }): Promise<boolean> {
    const [row] = await db
      .select({ id: autoMessageSends.id })
      .from(autoMessageSends)
      .where(
        and(
          eq(autoMessageSends.orgId, input.orgId),
          eq(autoMessageSends.purpose, input.purpose),
          eq(autoMessageSends.subjectType, input.subjectType),
          eq(autoMessageSends.subjectId, input.subjectId),
          eq(autoMessageSends.periodKey, input.periodKey),
        ),
      )
      .limit(1);
    return Boolean(row);
  },

  /** Idempotent: a row that is already there is left alone. */
  async insertLedgerRow(input: { orgId: string; purpose: ScheduledKey; subjectType: LedgerSubject; subjectId: string; periodKey: string }): Promise<void> {
    await db.insert(autoMessageSends).values(input).onConflictDoNothing();
  },

  // ── selectors ──

  /**
   * A1. Quotes sent on a UK day in [fromDay, toDay] that nobody has opened since, whose deal is still at the quote
   * stage (not booked, not lost, not deleted, not a test deal), not accepted, not superseded by a later quote on the
   * same deal, whose link still opens, and which have not been followed up already.
   */
  async findQuoteFollowUpCandidates(q: DayRangeQuery): Promise<QuoteCandidate[]> {
    // The link end date lives in quote_link_expiry. A database without that table has no end dates (every link opens).
    try {
      return await selectQuoteFollowUps(q, true);
    } catch (err) {
      if (!isUndefinedTable(err)) throw err;
      return selectQuoteFollowUps(q, false);
    }
  },

  /**
   * A2. Live bookings (the shared live-booking rule) with at least one night whose return day (travel date + nights)
   * is in [fromDay, toDay], not already welcomed home.
   */
  async findWelcomeHomeCandidates(q: DayRangeQuery): Promise<BookingCandidate[]> {
    const rows = await db
      .select({
        bookingId: bookingTable.id,
        transactionId: bookingTable.transaction_id,
        destination: bookingTable.title,
        travelDate: bookingTable.travel_date,
        nights: bookingTable.num_of_nights,
        haysRef: bookingTable.hays_ref,
        supplierRef: bookingTable.supplier_ref,
        clientId: clientTable.id,
        firstName: clientTable.firstName,
        surename: clientTable.surename,
        clientStatus: clientTable.status,
        ownerUserId: transactionTable.user_id,
        ownerBranchId: transactionTable.branch_id,
      })
      .from(bookingTable)
      .innerJoin(transactionTable, eq(bookingTable.transaction_id, transactionTable.id))
      .innerJoin(clientTable, eq(clientTable.id, transactionTable.client_id))
      .where(
        and(
          ...reachableClient(q.orgId),
          ...notHomeworkerHandled(q.orgId, true),
          ...liveBookingConds(),
          sql`${bookingTable.num_of_nights} > 0`,
          sql`(${bookingTable.travel_date} + ${bookingTable.num_of_nights}) between ${q.fromDay}::date and ${q.toDay}::date`,
          notInLedger(q.orgId, "welcome_home", "booking", sql`${bookingTable.id}::text`, "once"),
        ),
      )
      .orderBy(asc(bookingTable.travel_date), asc(bookingTable.id))
      .limit(q.limit ?? 5000);
    return rows.map((r) => ({ kind: "booking" as const, orgId: q.orgId, ...r }));
  },

  /**
   * A3. Clients whose date of birth is celebrated on one of the given UK days (29 Feb on 28 Feb in a non-leap year),
   * not already wished a happy birthday for this period (year). Birth dates in the future are ignored.
   */
  async findBirthdayCandidates(q: BirthdayQuery): Promise<BirthdayCandidate[]> {
    const monthDays = Array.from(new Set(q.days.flatMap((d) => birthdayMonthDaysFor(d))));
    if (monthDays.length === 0) return [];
    const lastDay = [...q.days].sort().at(-1) ?? q.days[0] ?? "";
    const rows = await db
      .select({ clientId: clientTable.id, firstName: clientTable.firstName, surename: clientTable.surename, clientStatus: clientTable.status, dob: clientTable.DOB })
      .from(clientTable)
      .where(
        and(
          ...reachableClient(q.orgId),
          ...notHomeworkerHandled(q.orgId, false),
          isNotNull(clientTable.DOB),
          sql`${clientTable.DOB} <= ${lastDay}::date`,
          inArray(sql`to_char(${clientTable.DOB}, 'MM-DD')`, monthDays),
          notInLedger(q.orgId, "birthday", "client", sql`${clientTable.id}::text`, q.periodKey),
        ),
      )
      .orderBy(asc(clientTable.id))
      .limit(q.limit ?? 5000);
    return rows
      .filter((r): r is typeof r & { dob: string } => r.dob !== null)
      .map((r) => ({ kind: "client" as const, orgId: q.orgId, ...r }));
  },
};
