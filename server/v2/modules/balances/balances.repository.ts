import { and, asc, desc, eq, gte, inArray, isNotNull, isNull, lt, ne, sql, type SQL, type SQLWrapper } from "drizzle-orm";
import { db, withDbTransaction } from "../../config/database";
import {
  booking,
  bookingBalanceDueChanges,
  bookingBalanceReminders,
  bookingBalanceState,
  bookingDepartureChecks,
  bookingIsellChecks,
  bookingPayments,
  branches,
  clientTable,
  org_tour_operator,
  organization,
  transaction,
  user,
} from "@shared/schema";
import { BALANCE_LIMITS, type BalanceFilter } from "@shared/balances/balances.contract";
import { liveBookingCond } from "../../utils/live-booking";
import { NO_FLATTEN_LIMIT } from "../../utils/money-once";
import { bookingDealScopeConds } from "../agent-profile/agent-profile.sql";
import { clientNameExpr, destinationExpr, searchCond } from "../departures/departures.sql";
import { penceToDecimal, toPence } from "./balances.math";
import {
  bookingPaidPenceExpr,
  bookingTotalPenceExpr,
  defaultDueDateExpr,
  effectiveDueDateExpr,
  legacyTickExpr,
  owingOf,
  paidInFullOf,
  pgInt,
  stillToPayOf,
  ymdText,
} from "./balances.sql";
import type {
  BalanceAccess,
  CorePage,
  CoreRow,
  DueChangeRecord,
  ListQueryInput,
  LockedState,
  NewPayment,
  OwingBookingRef,
  PaymentPatch,
  PaymentRecord,
  ReceiptPaymentRecord,
  SummaryRaw,
} from "./balances.types";

// Reads and writes for Balances. Every read starts from the organisation (through the client); a payment, a state row
// or a due-date change is only ever touched with the booking id AND the organisation that booking was proven to be in.

/** A named column of a derived table: plain table columns would clash on `id` / `name` across the joins. */
function named<T>(expr: SQLWrapper, name: string) {
  return sql<T>`${expr}`.as(name);
}

/**
 * One row per booking with the money and dates computed once. Callers add the scope in `conds`. Every figure is
 * derived from balances.sql, so this is the same rule every other reader of "paid" uses.
 */
function coreQuery(todayYmd: string, conds: SQL[]) {
  const total = bookingTotalPenceExpr();
  const paid = bookingPaidPenceExpr();
  return db
    .select({
      bookingId: named<string>(booking.id, "booking_id"),
      transactionId: named<string>(transaction.id, "transaction_id"),
      clientId: named<string>(clientTable.id, "client_id"),
      orgId: named<string>(clientTable.orgId, "org_id"),
      branchId: named<string | null>(transaction.branch_id, "branch_id"),
      isLive: named<boolean>(sql`(${liveBookingCond()})`, "is_live"),
      firstName: named<string>(clientTable.firstName, "first_name"),
      surename: named<string>(clientTable.surename, "surename"),
      destination: named<string | null>(destinationExpr(), "destination"),
      haysRef: named<string>(booking.hays_ref, "hays_ref"),
      passengers: named<number>(sql`(${booking.adult} + ${booking.child} + ${booking.infant})`, "passengers"),
      agentId: named<string | null>(transaction.user_id, "agent_id"),
      agentName: named<string | null>(user.name, "agent_name"),
      travelDate: named<string>(ymdText(booking.travel_date), "travel_date"),
      createdDay: named<string | null>(sql`to_char(${booking.date_created} AT TIME ZONE 'Europe/London', 'YYYY-MM-DD')`, "created_day"),
      defaultDue: named<string>(ymdText(defaultDueDateExpr()), "default_due"),
      overrideDue: named<string | null>(ymdText(bookingBalanceState.dueDateOverride), "override_due"),
      effectiveDue: named<string>(ymdText(effectiveDueDateExpr()), "effective_due"),
      daysToDue: named<number>(sql`(${effectiveDueDateExpr()} - ${todayYmd}::date)`, "days_to_due"),
      daysToTravel: named<number>(sql`(${booking.travel_date} - ${todayYmd}::date)`, "days_to_travel"),
      totalPence: named<string>(pgInt(total), "total_pence"),
      paidPence: named<string>(pgInt(paid), "paid_pence"),
      walletPence: named<string>(sql`(ROUND(COALESCE(CAST(${booking.wallet_credit} AS DECIMAL), 0) * 100))::bigint`, "wallet_pence"),
      legacyTick: named<boolean>(legacyTickExpr(), "legacy_tick"),
      legacyTickByName: named<string | null>(
        sql`(CASE WHEN ${bookingDepartureChecks.lastChangeWhat} = 'Fully paid' THEN ${bookingDepartureChecks.lastChangeByName} END)`,
        "legacy_tick_by_name",
      ),
      legacyTickAt: named<Date | null>(
        sql`(CASE WHEN ${bookingDepartureChecks.lastChangeWhat} = 'Fully paid' THEN ${bookingDepartureChecks.lastChangeAt} END)`,
        "legacy_tick_at",
      ),
      cycle: named<number>(sql`COALESCE(${bookingBalanceState.reminderCycle}, 0)`, "cycle"),
      sentInCycle: named<number>(
        sql`(SELECT COUNT(*) FROM ${bookingBalanceReminders} WHERE ${bookingBalanceReminders.bookingId} = ${booking.id}
          AND ${bookingBalanceReminders.cycle} = COALESCE(${bookingBalanceState.reminderCycle}, 0)
          AND ${bookingBalanceReminders.status} IN ('sent', 'fallback'))::int`,
        "sent_in_cycle",
      ),
      shopPhone: named<string | null>(branches.phone, "shop_phone"),
      orgName: named<string | null>(organization.name, "org_name"),
    })
    .from(booking)
    .innerJoin(transaction, eq(booking.transaction_id, transaction.id))
    .innerJoin(clientTable, eq(transaction.client_id, clientTable.id))
    .leftJoin(user, eq(user.id, transaction.user_id))
    .leftJoin(branches, eq(branches.id, transaction.branch_id))
    .leftJoin(organization, eq(organization.id, clientTable.orgId))
    .leftJoin(bookingDepartureChecks, eq(bookingDepartureChecks.bookingId, booking.id))
    .leftJoin(bookingBalanceState, eq(bookingBalanceState.bookingId, booking.id))
    .leftJoin(
      org_tour_operator,
      and(eq(org_tour_operator.tour_operator_id, booking.main_tour_operator_id), eq(org_tour_operator.org_id, clientTable.orgId)),
    )
    .where(and(...conds));
}

type CoreRaw = Awaited<ReturnType<typeof coreQuery>>[number];

function toCoreRow(r: CoreRaw): CoreRow {
  return {
    bookingId: r.bookingId,
    transactionId: r.transactionId,
    clientId: r.clientId,
    orgId: r.orgId,
    branchId: r.branchId,
    isLive: r.isLive === true,
    firstName: r.firstName,
    surename: r.surename,
    destination: r.destination,
    haysRef: r.haysRef,
    passengers: Number(r.passengers),
    agentId: r.agentId,
    agentName: r.agentName,
    travelDate: r.travelDate,
    createdDay: r.createdDay,
    defaultDue: r.defaultDue,
    overrideDue: r.overrideDue,
    effectiveDue: r.effectiveDue,
    daysToDue: Number(r.daysToDue),
    daysToTravel: Number(r.daysToTravel),
    totalPence: Number(r.totalPence),
    paidPence: Number(r.paidPence),
    walletPence: Number(r.walletPence),
    legacyTick: r.legacyTick === true,
    legacyTickByName: r.legacyTickByName,
    legacyTickAt: r.legacyTickAt,
    cycle: Number(r.cycle),
    sentInCycle: Number(r.sentInCycle),
    shopPhone: r.shopPhone,
    orgName: r.orgName,
  };
}

/** Upcoming live bookings of the organisation (and shop, when narrowed): the Balances scope. */
function upcomingConds(access: BalanceAccess, todayYmd: string): SQL[] {
  return [...bookingDealScopeConds({ orgId: access.orgId, branchId: access.branchId ?? undefined }), gte(booking.travel_date, todayYmd)];
}

type Core = ReturnType<typeof derived>;

/**
 * The derived table of the scope; outer conditions and aggregates read its columns, each computed once per booking.
 * NO_FLATTEN_LIMIT: without it every outer aggregate gets its own copy of the money subqueries, and with JIT on the
 * summary then takes most of a minute to compile.
 */
function derived(todayYmd: string, conds: SQL[]) {
  return coreQuery(todayYmd, conds).limit(NO_FLATTEN_LIMIT).as("core");
}

function rules(core: Core) {
  const paidInFull = paidInFullOf(core.totalPence, core.paidPence, core.legacyTick);
  const owing = owingOf(core.totalPence, core.paidPence, core.legacyTick);
  const noTotal = sql<boolean>`(NOT ${paidInFull} AND ${core.totalPence} <= 0)`;
  const stillToPay = stillToPayOf(core.totalPence, core.paidPence, core.legacyTick);
  const overdue = sql<boolean>`(${owing} AND ${core.daysToDue} < 0)`;
  const week = sql<boolean>`(${owing} AND ${core.daysToDue} BETWEEN 0 AND ${sql.raw(String(BALANCE_LIMITS.weekDays))})`;
  const month = sql<boolean>`(${owing} AND ${core.daysToDue} BETWEEN ${sql.raw(String(BALANCE_LIMITS.weekDays + 1))} AND ${sql.raw(String(BALANCE_LIMITS.monthDays))})`;
  const later = sql<boolean>`(${owing} AND ${core.daysToDue} > ${sql.raw(String(BALANCE_LIMITS.monthDays))})`;
  // "Balances due": overdue or due within a month (no lower limit).
  const due = sql<boolean>`(${owing} AND ${core.daysToDue} <= ${sql.raw(String(BALANCE_LIMITS.monthDays))})`;
  return { paidInFull, owing, noTotal, stillToPay, due, overdue, week, month, later };
}

function filterCond(core: Core, filter: BalanceFilter): SQL | undefined {
  const r = rules(core);
  switch (filter) {
    // "All" = everything that still needs attention: owing, plus bookings with no price ("No price set"). Paid ones sit under "Paid".
    case "all": return sql`(${r.owing} OR ${r.noTotal})`;
    case "due": return r.due;
    case "paid": return r.paidInFull;
    case "overdue": return r.overdue;
    case "week": return r.week;
    case "month": return r.month;
  }
}

/** The effective due date inside the picked range (inclusive, either end open). */
function dueRangeConds(core: Core, input: Pick<ListQueryInput, "dueFrom" | "dueTo">): SQL[] {
  const conds: SQL[] = [];
  if (input.dueFrom) conds.push(sql`${core.effectiveDue}::date >= ${input.dueFrom}::date`);
  if (input.dueTo) conds.push(sql`${core.effectiveDue}::date <= ${input.dueTo}::date`);
  return conds;
}

const num = (v: string | number | null | undefined): number => Number(v ?? 0);

export const balancesRepository = {
  /** Runs `fn` in ONE database transaction: every repository call inside joins it (see withDbTransaction). */
  withTransaction<T>(fn: () => Promise<T>): Promise<T> {
    return withDbTransaction(fn);
  },

  /** One page of the list: filtered in SQL (scope, agent, search, then the status filter and due dates), owing first by due date. */
  async listPage(access: BalanceAccess, todayYmd: string, input: ListQueryInput): Promise<CorePage> {
    const conds = upcomingConds(access, todayYmd);
    if (input.agentId) conds.push(eq(transaction.user_id, input.agentId));
    const search = searchCond(input.q, [clientNameExpr(), booking.hays_ref, destinationExpr()]);
    if (search) conds.push(search);
    const core = derived(todayYmd, conds);
    const r = rules(core);
    const where = and(filterCond(core, input.filter), ...dueRangeConds(core, input));
    const order = [
      sql`(CASE WHEN ${r.owing} THEN 0 WHEN ${r.noTotal} THEN 1 ELSE 2 END) ASC`,
      sql`(CASE WHEN ${r.owing} THEN ${core.effectiveDue} END) ASC NULLS LAST`,
      sql`${core.travelDate} ASC`,
      sql`${core.bookingId} ASC`,
    ];
    const [rows, counted] = await Promise.all([
      db.select().from(core).where(where).orderBy(...order).limit(input.pageSize).offset((input.page - 1) * input.pageSize),
      db.select({ n: sql<number>`COUNT(*)::int` }).from(core).where(where),
    ]);
    return { rows: rows.map(toCoreRow), total: Number(counted[0]?.n ?? 0) };
  },

  /** The figures of the whole scope (never narrowed by the list's filters, agent or search). */
  async summary(access: BalanceAccess, todayYmd: string): Promise<SummaryRaw> {
    const core = derived(todayYmd, upcomingConds(access, todayYmd));
    const r = rules(core);
    const sumWhere = (cond: SQL) => sql<string>`COALESCE(SUM(CASE WHEN ${cond} THEN ${r.stillToPay} ELSE 0 END), 0)::bigint`;
    const countWhere = (cond: SQL) => sql<number>`(COUNT(*) FILTER (WHERE ${cond}))::int`;
    const [row] = await db
      .select({
        totalOwingPence: sumWhere(r.owing),
        owingCount: countWhere(r.owing),
        overduePence: sumWhere(r.overdue),
        overdueCount: countWhere(r.overdue),
        overdueTravelWithin14: countWhere(sql`(${r.overdue} AND ${core.daysToTravel} <= ${sql.raw(String(BALANCE_LIMITS.travelSoonDays))})`),
        weekPence: sumWhere(r.week),
        weekCount: countWhere(r.week),
        monthPence: sumWhere(r.month),
        monthCount: countWhere(r.month),
        laterPence: sumWhere(r.later),
        laterCount: countWhere(r.later),
        paidInFullCount: countWhere(r.paidInFull),
        noTotalCount: countWhere(r.noTotal),
        bulkEligibleCount: countWhere(sql`(${r.overdue} AND ${core.sentInCycle} < 3)`),
      })
      .from(core);
    return {
      totalOwingPence: num(row?.totalOwingPence),
      owingCount: num(row?.owingCount),
      overduePence: num(row?.overduePence),
      overdueCount: num(row?.overdueCount),
      overdueTravelWithin14: num(row?.overdueTravelWithin14),
      weekPence: num(row?.weekPence),
      weekCount: num(row?.weekCount),
      monthPence: num(row?.monthPence),
      monthCount: num(row?.monthCount),
      laterPence: num(row?.laterPence),
      laterCount: num(row?.laterCount),
      paidInFullCount: num(row?.paidInFullCount),
      noTotalCount: num(row?.noTotalCount),
      bulkEligibleCount: num(row?.bulkEligibleCount),
    };
  },

  /** The agents who own at least one upcoming booking in the scope, by name. */
  async listAgents(access: BalanceAccess, todayYmd: string): Promise<{ id: string; name: string }[]> {
    const core = derived(todayYmd, upcomingConds(access, todayYmd));
    const rows = await db
      .selectDistinct({ id: core.agentId, name: core.agentName })
      .from(core)
      .where(isNotNull(core.agentId))
      .orderBy(asc(core.agentName));
    return rows.flatMap((r) => (r.id ? [{ id: r.id, name: r.name ?? "Unknown" }] : []));
  },

  /**
   * Overdue bookings with a reminder still to send, whole scope, oldest due date first: the bulk send's set. `limit`
   * keeps the first N; `total` is the full count (what the confirm step showed).
   */
  async listBulkEligible(access: BalanceAccess, todayYmd: string, limit: number): Promise<CorePage> {
    const core = derived(todayYmd, upcomingConds(access, todayYmd));
    const r = rules(core);
    const where = sql`(${r.overdue} AND ${core.sentInCycle} < 3)`;
    const [rows, counted] = await Promise.all([
      db.select().from(core).where(where).orderBy(sql`${core.effectiveDue} ASC`, sql`${core.bookingId} ASC`).limit(limit),
      db.select({ n: sql<number>`COUNT(*)::int` }).from(core).where(where),
    ]);
    return { rows: rows.map(toCoreRow), total: Number(counted[0]?.n ?? 0) };
  },

  /**
   * Every booking in the scope that is still owing (the Balances "owing" rule, rules().owing), whatever the list's filters
   * say: ids and HAY references only, no pagination, soonest due date first. The "Check unpaid in iSell" set.
   */
  async listOwingForIsell(access: BalanceAccess, todayYmd: string): Promise<OwingBookingRef[]> {
    const core = derived(todayYmd, upcomingConds(access, todayYmd));
    const r = rules(core);
    const rows = await db
      .select({ bookingId: core.bookingId, haysRef: core.haysRef, isLive: core.isLive })
      .from(core)
      .where(r.owing)
      .orderBy(sql`${core.effectiveDue} ASC`, sql`${core.bookingId} ASC`);
    return rows.map((x) => ({ bookingId: x.bookingId, haysRef: x.haysRef ?? "", isLive: x.isLive === true }));
  },

  /**
   * One booking of the organisation by id, with no live or date limit (the caller checks isLive where it matters). Null
   * when the booking is not in this organisation: another agency's id reads as not found.
   */
  async findCore(orgId: string, bookingId: string, todayYmd: string): Promise<CoreRow | null> {
    const [row] = await coreQuery(todayYmd, [eq(booking.id, bookingId), eq(clientTable.orgId, orgId)]).limit(1);
    return row ? toCoreRow(row) : null;
  },

  /** Same, with no organisation test: only after the caller proved the booking readable for this user. */
  async findCoreReadable(bookingId: string, todayYmd: string): Promise<CoreRow | null> {
    const [row] = await coreQuery(todayYmd, [eq(booking.id, bookingId)]).limit(1);
    return row ? toCoreRow(row) : null;
  },

  /** Payments dated in [fromYmd, toExclYmd), live (not deleted), on live bookings of the scope. */
  async collectedBetween(access: BalanceAccess, fromYmd: string, toExclYmd: string): Promise<number> {
    const [row] = await db
      .select({ pence: sql<string>`COALESCE(SUM(ROUND(${bookingPayments.amount} * 100)), 0)::bigint` })
      .from(bookingPayments)
      .innerJoin(booking, eq(booking.id, bookingPayments.bookingId))
      .innerJoin(transaction, eq(booking.transaction_id, transaction.id))
      .innerJoin(clientTable, eq(transaction.client_id, clientTable.id))
      .where(
        and(
          ...bookingDealScopeConds({ orgId: access.orgId, branchId: access.branchId ?? undefined }),
          eq(bookingPayments.orgId, access.orgId),
          isNull(bookingPayments.deletedAt),
          gte(bookingPayments.paidAt, fromYmd),
          lt(bookingPayments.paidAt, toExclYmd),
        ),
      );
    return num(row?.pence);
  },

  async findUserName(userId: string): Promise<string | null> {
    const [row] = await db.select({ name: user.name }).from(user).where(eq(user.id, userId)).limit(1);
    return row?.name ?? null;
  },

  // ── payments ──

  /** Live payments of a booking, newest first. */
  async listPayments(orgId: string, bookingId: string): Promise<PaymentRecord[]> {
    const rows = await db
      .select({ p: bookingPayments, checkedAt: bookingIsellChecks.checkedAt })
      .from(bookingPayments)
      .leftJoin(bookingIsellChecks, eq(bookingIsellChecks.id, bookingPayments.isellCheckId))
      .where(and(eq(bookingPayments.bookingId, bookingId), eq(bookingPayments.orgId, orgId), isNull(bookingPayments.deletedAt)))
      .orderBy(desc(bookingPayments.paidAt), desc(bookingPayments.createdAt), desc(bookingPayments.id));
    return rows.map(({ p: r, checkedAt }) => ({
      id: r.id,
      amountPence: toPence(r.amount),
      method: r.method,
      paidAt: r.paidAt,
      note: r.note,
      createdByName: r.createdByName,
      createdAt: r.createdAt,
      source: r.source,
      isellCheckedAt: checkedAt ?? null,
    }));
  },

  /** The latest live payment of each booking (by paid date, then entry time). */
  async latestPayments(orgId: string, bookingIds: string[]): Promise<Map<string, { paidAt: string; method: PaymentRecord["method"] }>> {
    const out = new Map<string, { paidAt: string; method: PaymentRecord["method"] }>();
    if (bookingIds.length === 0) return out;
    const rows = await db
      .select({ bookingId: bookingPayments.bookingId, paidAt: bookingPayments.paidAt, method: bookingPayments.method })
      .from(bookingPayments)
      .where(and(inArray(bookingPayments.bookingId, bookingIds), eq(bookingPayments.orgId, orgId), isNull(bookingPayments.deletedAt)))
      .orderBy(desc(bookingPayments.paidAt), desc(bookingPayments.createdAt), desc(bookingPayments.id));
    for (const r of rows) if (!out.has(r.bookingId)) out.set(r.bookingId, { paidAt: r.paidAt, method: r.method });
    return out;
  },

  /** One live payment of THIS booking in THIS organisation (a payment id of another booking or agency is null). */
  async findPayment(orgId: string, bookingId: string, paymentId: string): Promise<PaymentRecord | null> {
    const [r] = await db
      .select()
      .from(bookingPayments)
      .where(
        and(
          eq(bookingPayments.id, paymentId),
          eq(bookingPayments.bookingId, bookingId),
          eq(bookingPayments.orgId, orgId),
          isNull(bookingPayments.deletedAt),
        ),
      )
      .limit(1);
    return r
      ? { id: r.id, amountPence: toPence(r.amount), method: r.method, paidAt: r.paidAt, note: r.note, createdByName: r.createdByName, createdAt: r.createdAt, source: r.source, isellCheckedAt: null }
      : null;
  },

  async insertPayment(p: NewPayment): Promise<string> {
    const [row] = await db
      .insert(bookingPayments)
      .values({
        orgId: p.orgId,
        bookingId: p.bookingId,
        amount: penceToDecimal(p.amountPence),
        method: p.method,
        paidAt: p.paidAt,
        note: p.note,
        createdBy: p.userId,
        createdByName: p.userName,
        source: p.source ?? "staff",
        isellCheckId: p.isellCheckId ?? null,
        isellReceiptId: p.isellReceiptId ?? null,
      })
      .returning({ id: bookingPayments.id });
    return (row as { id: string }).id;
  },

  // ── iSell receipts (reader) ──

  /** Every payment of the booking, deleted ones included (a receipt staff removed must never be added back). */
  async listPaymentsWithDeleted(orgId: string, bookingId: string): Promise<ReceiptPaymentRecord[]> {
    const rows = await db
      .select()
      .from(bookingPayments)
      .where(and(eq(bookingPayments.bookingId, bookingId), eq(bookingPayments.orgId, orgId)))
      .orderBy(asc(bookingPayments.createdAt), asc(bookingPayments.id));
    return rows.map((r) => ({
      id: r.id,
      amountPence: toPence(r.amount),
      paidAt: r.paidAt,
      source: r.source,
      isellReceiptId: r.isellReceiptId,
      deleted: r.deletedAt !== null,
      edited: r.updatedAt !== null,
      createdAt: r.createdAt,
    }));
  },

  /** Which of these receipt ids this agency already has on ANOTHER booking (the id is unique per agency). */
  async findReceiptIdsOnOtherBookings(orgId: string, bookingId: string, receiptIds: string[]): Promise<Set<string>> {
    if (receiptIds.length === 0) return new Set();
    const rows = await db
      .select({ id: bookingPayments.isellReceiptId })
      .from(bookingPayments)
      .where(and(eq(bookingPayments.orgId, orgId), ne(bookingPayments.bookingId, bookingId), inArray(bookingPayments.isellReceiptId, receiptIds)));
    return new Set(rows.flatMap((r) => (r.id ? [r.id] : [])));
  },

  /** Inserts a receipt payment unless the receipt already has one (any state). Returns the id, or null when it already existed. */
  async insertReceiptPayment(p: NewPayment & { isellReceiptId: string }): Promise<string | null> {
    const [row] = await db
      .insert(bookingPayments)
      .values({
        orgId: p.orgId,
        bookingId: p.bookingId,
        amount: penceToDecimal(p.amountPence),
        method: p.method,
        paidAt: p.paidAt,
        note: p.note,
        createdBy: p.userId,
        createdByName: p.userName,
        source: p.source ?? "isell",
        isellCheckId: p.isellCheckId ?? null,
        isellReceiptId: p.isellReceiptId,
      })
      .onConflictDoNothing()
      .returning({ id: bookingPayments.id });
    return row?.id ?? null;
  },

  /** Marks a live, unlinked payment as mirroring this receipt (source, method, date and amount are kept). Returns whether it linked. */
  async linkPaymentToReceipt(orgId: string, bookingId: string, paymentId: string, receiptId: string): Promise<boolean> {
    const rows = await db
      .update(bookingPayments)
      .set({ isellReceiptId: receiptId })
      .where(
        and(
          eq(bookingPayments.id, paymentId),
          eq(bookingPayments.bookingId, bookingId),
          eq(bookingPayments.orgId, orgId),
          isNull(bookingPayments.deletedAt),
          isNull(bookingPayments.isellReceiptId),
        ),
      )
      .returning({ id: bookingPayments.id });
    return rows.length > 0;
  },

  /** Soft-deletes an old lump "From iSell" top-up (source isell, no receipt id), leaving the reason in its note. */
  async replaceLumpPayment(orgId: string, bookingId: string, paymentId: string, reason: string): Promise<boolean> {
    const rows = await db
      .update(bookingPayments)
      .set({ deletedAt: sql`now()`, deletedBy: null, note: reason.slice(0, 200) })
      .where(
        and(
          eq(bookingPayments.id, paymentId),
          eq(bookingPayments.bookingId, bookingId),
          eq(bookingPayments.orgId, orgId),
          eq(bookingPayments.source, "isell"),
          isNull(bookingPayments.isellReceiptId),
          isNull(bookingPayments.deletedAt),
        ),
      )
      .returning({ id: bookingPayments.id });
    return rows.length > 0;
  },

  /** Bookings that still carry an old lump top-up and have not departed (travel date on or after the London day): what the receipts backfill asks the reader to read. */
  async listBookingsWithLumpPayments(todayYmd: string): Promise<{ orgId: string; bookingId: string; haysRef: string }[]> {
    const rows = await db
      .selectDistinct({ orgId: bookingPayments.orgId, bookingId: bookingPayments.bookingId, haysRef: booking.hays_ref })
      .from(bookingPayments)
      .innerJoin(booking, eq(booking.id, bookingPayments.bookingId))
      .where(and(eq(bookingPayments.source, "isell"), isNull(bookingPayments.isellReceiptId), isNull(bookingPayments.deletedAt), gte(booking.travel_date, todayYmd)));
    return rows;
  },

  async updatePayment(orgId: string, bookingId: string, paymentId: string, patch: PaymentPatch, userId: string | null): Promise<void> {
    await db
      .update(bookingPayments)
      .set({
        ...(patch.amountPence !== undefined ? { amount: penceToDecimal(patch.amountPence) } : {}),
        ...(patch.method !== undefined ? { method: patch.method } : {}),
        ...(patch.paidAt !== undefined ? { paidAt: patch.paidAt } : {}),
        ...(patch.note !== undefined ? { note: patch.note } : {}),
        updatedBy: userId,
        updatedAt: sql`now()`,
      })
      .where(and(eq(bookingPayments.id, paymentId), eq(bookingPayments.bookingId, bookingId), eq(bookingPayments.orgId, orgId), isNull(bookingPayments.deletedAt)));
  },

  async softDeletePayment(orgId: string, bookingId: string, paymentId: string, userId: string | null): Promise<void> {
    await db
      .update(bookingPayments)
      .set({ deletedAt: sql`now()`, deletedBy: userId })
      .where(and(eq(bookingPayments.id, paymentId), eq(bookingPayments.bookingId, bookingId), eq(bookingPayments.orgId, orgId), isNull(bookingPayments.deletedAt)));
  },

  // ── the booking's state row (also the lock row) ──

  /**
   * Inside a transaction: create the state row when missing, then read it with a row lock (FOR UPDATE), so two writers
   * of the same booking run one after the other and each recomputes the money after the other's commit.
   */
  async lockState(orgId: string, bookingId: string): Promise<LockedState> {
    await db.insert(bookingBalanceState).values({ bookingId, orgId }).onConflictDoNothing();
    const [row] = await db
      .select({ reminderCycle: bookingBalanceState.reminderCycle, dueDateOverride: bookingBalanceState.dueDateOverride })
      .from(bookingBalanceState)
      .where(and(eq(bookingBalanceState.bookingId, bookingId), eq(bookingBalanceState.orgId, orgId)))
      .for("update");
    return { reminderCycle: row?.reminderCycle ?? 0, dueDateOverride: row?.dueDateOverride ?? null };
  },

  async setDueOverride(orgId: string, bookingId: string, dueDate: string, restartReminders: boolean, userId: string | null): Promise<void> {
    await db
      .update(bookingBalanceState)
      .set({
        dueDateOverride: dueDate,
        ...(restartReminders ? { reminderCycle: sql`${bookingBalanceState.reminderCycle} + 1` } : {}),
        updatedBy: userId,
        updatedAt: sql`now()`,
      })
      .where(and(eq(bookingBalanceState.bookingId, bookingId), eq(bookingBalanceState.orgId, orgId)));
  },

  async clearLegacyPaid(orgId: string, bookingId: string, userId: string | null, userName: string | null): Promise<void> {
    await db
      .update(bookingBalanceState)
      .set({ legacyPaidClearedBy: userId, legacyPaidClearedByName: userName, legacyPaidClearedAt: sql`now()`, updatedBy: userId, updatedAt: sql`now()` })
      .where(and(eq(bookingBalanceState.bookingId, bookingId), eq(bookingBalanceState.orgId, orgId)));
  },

  async insertDueChange(c: {
    orgId: string;
    bookingId: string;
    fromDate: string;
    toDate: string;
    reason: string | null;
    restartedReminders: boolean;
    clientTold: boolean;
    clientToldStatus: string | null;
    userId: string | null;
    userName: string | null;
  }): Promise<void> {
    await db.insert(bookingBalanceDueChanges).values({
      orgId: c.orgId,
      bookingId: c.bookingId,
      fromDate: c.fromDate,
      toDate: c.toDate,
      reason: c.reason,
      restartedReminders: c.restartedReminders,
      clientTold: c.clientTold,
      clientToldStatus: c.clientToldStatus,
      changedBy: c.userId,
      changedByName: c.userName,
    });
  },

  /** The "Date changes" history, newest first. */
  async listDueChanges(orgId: string, bookingId: string): Promise<DueChangeRecord[]> {
    const rows = await db
      .select()
      .from(bookingBalanceDueChanges)
      .where(and(eq(bookingBalanceDueChanges.bookingId, bookingId), eq(bookingBalanceDueChanges.orgId, orgId)))
      .orderBy(desc(bookingBalanceDueChanges.createdAt), desc(bookingBalanceDueChanges.id));
    return rows.map((r) => ({
      fromDate: r.fromDate,
      toDate: r.toDate,
      reason: r.reason,
      restartedReminders: r.restartedReminders,
      clientTold: r.clientTold,
      changedByName: r.changedByName,
      createdAt: r.createdAt,
    }));
  },
};
