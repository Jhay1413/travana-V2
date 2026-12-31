import { and, eq, inArray, lt, or, sql, type SQL } from "drizzle-orm";
import { AppError } from "../../utils/error-handler";
import { db } from "../../config/database";
import { booking, bookingBalanceState, bookingDepartureChecks, clientTable, org_tour_operator, tour_operator, transaction, user } from "@shared/schema";
import {
  bookingMoneyOnce,
  effectiveDueDateExpr,
  legacyTickExpr,
  owingOf,
  paidInFullOf,
  paidViaOf,
  ymdText,
} from "../balances/balances.sql";
import { departureConds, departureWhere, destinationExpr, dueNowExpr, ticketsConds, travelThenNameOrder } from "./departures.sql";
import type {
  BalanceCandidate, CheckStamp, ChecksPatch, ChecksState, DepartureAccess, DepartureChecks, DepartureFilter,
  DepartureRawRow, FacetsRaw, RawPage, StoredChecks, TicketsPageFilter,
} from "./departures.types";

const STATE_COLUMNS = {
  checkIn: bookingDepartureChecks.checkIn,
  ticketsInHouse: bookingDepartureChecks.ticketsInHouse,
  passportInfo: bookingDepartureChecks.passportInfo,
  ticketsPickUp: bookingDepartureChecks.ticketsPickUp,
  completed: bookingDepartureChecks.completed,
  fullyPaid: bookingDepartureChecks.fullyPaid,
  passportInfoAuto: bookingDepartureChecks.passportInfoAuto,
  ticketsInHouseAuto: bookingDepartureChecks.ticketsInHouseAuto,
  checkInAuto: bookingDepartureChecks.checkInAuto,
  ticketsPickUpMethod: bookingDepartureChecks.ticketsPickUpMethod,
  ticketsPickUpBy: bookingDepartureChecks.ticketsPickUpBy,
  ticketsPickUpByName: bookingDepartureChecks.ticketsPickUpByName,
  ticketsPickUpAt: bookingDepartureChecks.ticketsPickUpAt,
  lastChangeBy: bookingDepartureChecks.lastChangeBy,
  lastChangeByName: bookingDepartureChecks.lastChangeByName,
  lastChangeAt: bookingDepartureChecks.lastChangeAt,
  lastChangeWhat: bookingDepartureChecks.lastChangeWhat,
};

function toState(row: Omit<ChecksState, "ticketsPickUpMethod"> & { ticketsPickUpMethod: string | null }): ChecksState {
  const m = row.ticketsPickUpMethod;
  return { ...row, ticketsPickUpMethod: m === "in_shop" || m === "emailed" || m === "posted" ? m : null };
}

/** Postgres 42P01 (undefined_table), possibly wrapped by the driver. */
function isMissingTable(err: unknown): boolean {
  const e = err as { code?: string; cause?: { code?: string } } | null;
  return e?.code === "42P01" || e?.cause?.code === "42P01";
}

/** Until the migration is applied the table is missing: say so instead of a bare 500. */
async function guardMigrated<T>(run: () => Promise<T>): Promise<T> {
  try {
    return await run();
  } catch (err) {
    if (isMissingTable(err)) throw new AppError("Departures table not migrated yet", 500);
    throw err;
  }
}

/** The paid rules over money computed once per row; every query using them must join `join` (see bookingMoneyOnce). */
function moneyRules() {
  const { join, total, paid } = bookingMoneyOnce();
  const tick = legacyTickExpr();
  return { join, fullyPaid: paidInFullOf(total, paid, tick), owing: owingOf(total, paid, tick), paidVia: paidViaOf(total, paid, tick) };
}

/** The columns of one list row (shared by the bare list and the paged lists). */
function rowColumns(money: ReturnType<typeof moneyRules>) {
  return {
    bookingId: booking.id,
    transactionId: transaction.id,
    clientId: clientTable.id,
    firstName: clientTable.firstName,
    surename: clientTable.surename,
    travelDate: booking.travel_date,
    nights: booking.num_of_nights,
    travellers: sql<number>`(${booking.adult} + ${booking.child} + ${booking.infant})`,
    title: booking.title,
    destination: destinationExpr(),
    operatorName: tour_operator.name,
    operatorLogoUrl: tour_operator.logo_url,
    haysRef: booking.hays_ref,
    supplierRef: booking.supplier_ref,
    checkIn: bookingDepartureChecks.checkIn,
    ticketsInHouse: bookingDepartureChecks.ticketsInHouse,
    passportInfo: bookingDepartureChecks.passportInfo,
    ticketsPickUp: bookingDepartureChecks.ticketsPickUp,
    completed: bookingDepartureChecks.completed,
    // The shared paid-in-full rule (payments reach the total, or the old tick counts), never the raw tick.
    fullyPaid: money.fullyPaid,
    // Owing = not paid in full AND a total above 0 (a booking with no price is never owing).
    owing: money.owing,
    lastChangeBy: bookingDepartureChecks.lastChangeBy,
    lastChangeByName: bookingDepartureChecks.lastChangeByName,
    lastChangeAt: bookingDepartureChecks.lastChangeAt,
    lastChangeWhat: bookingDepartureChecks.lastChangeWhat,
    balanceDueWeeks: org_tour_operator.balance_due_weeks,
    effectiveDue: ymdText(effectiveDueDateExpr()),
    paidVia: money.paidVia,
  };
}

interface PageSpec {
  orgId: string;
  where: SQL;
  orderBy: SQL[];
  limit: number;
  offset: number;
}

/** One page plus the size of the whole filtered set from the same query; counts separately only for an empty later page. */
async function selectPage(p: PageSpec): Promise<RawPage> {
  const money = moneyRules();
  const result = await guardMigrated(() => db
    .select({ ...rowColumns(money), totalCount: sql<number>`COUNT(*) OVER()::int` })
    .from(booking)
    .innerJoin(transaction, eq(booking.transaction_id, transaction.id))
    .innerJoin(clientTable, eq(transaction.client_id, clientTable.id))
    .leftJoin(tour_operator, eq(tour_operator.id, booking.main_tour_operator_id))
    .leftJoin(bookingDepartureChecks, eq(bookingDepartureChecks.bookingId, booking.id))
      .leftJoin(bookingBalanceState, eq(bookingBalanceState.bookingId, booking.id))
    .leftJoin(
      org_tour_operator,
      and(eq(org_tour_operator.tour_operator_id, booking.main_tour_operator_id), eq(org_tour_operator.org_id, p.orgId)),
    )
    .leftJoin(money.join, sql`true`)
    .where(p.where)
    .orderBy(...p.orderBy)
    .limit(p.limit)
    .offset(p.offset));
  const first = result[0];
  if (first) return { rows: result.map(({ totalCount: _t, ...row }) => row), total: Number(first.totalCount) };
  if (p.offset === 0) return { rows: [], total: 0 };
  const [counted] = await guardMigrated(() => db
    .select({ n: sql<number>`COUNT(*)::int` })
    .from(booking)
    .innerJoin(transaction, eq(booking.transaction_id, transaction.id))
    .innerJoin(clientTable, eq(transaction.client_id, clientTable.id))
    .leftJoin(tour_operator, eq(tour_operator.id, booking.main_tour_operator_id))
    .leftJoin(bookingDepartureChecks, eq(bookingDepartureChecks.bookingId, booking.id))
      .leftJoin(bookingBalanceState, eq(bookingBalanceState.bookingId, booking.id))
    .leftJoin(
      org_tour_operator,
      and(eq(org_tour_operator.tour_operator_id, booking.main_tour_operator_id), eq(org_tour_operator.org_id, p.orgId)),
    )
    .where(p.where));
  return { rows: [], total: Number(counted?.n ?? 0) };
}

/** Reads and the one write for the departures checklist. Every read starts from departureWhere (org first). */
export const departuresRepository = {
  /** Live bookings in the filter, soonest first then by client name. A booking with no checks row reads as nulls. */
  async listRows(f: DepartureFilter): Promise<DepartureRawRow[]> {
    const money = moneyRules();
    const query = db
      .select(rowColumns(money))
      .from(booking)
      .innerJoin(transaction, eq(booking.transaction_id, transaction.id))
      .innerJoin(clientTable, eq(transaction.client_id, clientTable.id))
      .leftJoin(tour_operator, eq(tour_operator.id, booking.main_tour_operator_id))
      .leftJoin(bookingDepartureChecks, eq(bookingDepartureChecks.bookingId, booking.id))
      .leftJoin(bookingBalanceState, eq(bookingBalanceState.bookingId, booking.id))
      .leftJoin(
        org_tour_operator,
        and(eq(org_tour_operator.tour_operator_id, booking.main_tour_operator_id), eq(org_tour_operator.org_id, f.orgId)),
      )
      .leftJoin(money.join, sql`true`)
      .where(departureWhere(f))
      .orderBy(...travelThenNameOrder());
    return guardMigrated(() => (f.limit ? query.limit(f.limit) : query));
  },

  /**
   * The Daily Brief's bounded read: live bookings travelling from `fromYmd` up to (not including) `toExclYmd`, plus
   * any later booking not ticked fully paid whose final-balance date is on or before `balanceDueByYmd` (overdue included).
   * Nothing else, so the read never grows with every future departure.
   */
  async listBriefRows(f: DepartureAccess & { fromYmd: string; toExclYmd: string; balanceDueByYmd: string }): Promise<DepartureRawRow[]> {
    const conds = departureConds({ orgId: f.orgId, branchId: f.branchId, fromYmd: f.fromYmd, toExclYmd: null });
    const money = moneyRules();
    const where = and(
      ...conds,
      or(
        lt(booking.travel_date, f.toExclYmd),
        and(money.owing, sql`${effectiveDueDateExpr()} <= ${f.balanceDueByYmd}::date`),
      ),
    ) as SQL;
    return guardMigrated(() => db
      .select(rowColumns(money))
      .from(booking)
      .innerJoin(transaction, eq(booking.transaction_id, transaction.id))
      .innerJoin(clientTable, eq(transaction.client_id, clientTable.id))
      .leftJoin(tour_operator, eq(tour_operator.id, booking.main_tour_operator_id))
      .leftJoin(bookingDepartureChecks, eq(bookingDepartureChecks.bookingId, booking.id))
      .leftJoin(bookingBalanceState, eq(bookingBalanceState.bookingId, booking.id))
      .leftJoin(
        org_tour_operator,
        and(eq(org_tour_operator.tour_operator_id, booking.main_tour_operator_id), eq(org_tour_operator.org_id, f.orgId)),
      )
      .leftJoin(money.join, sql`true`)
      .where(where)
      .orderBy(...travelThenNameOrder()));
  },

  /**
   * Live bookings from `fromYmd` on that are not ticked fully paid, each with the balance-due weeks of its main
   * operator in this organisation (null when there is no operator or no org_tour_operator row).
   */
  async listBalanceCandidates(f: DepartureFilter): Promise<BalanceCandidate[]> {
    const money = moneyRules();
    return guardMigrated(() => db
      .select({ travelDate: booking.travel_date, effectiveDue: ymdText(effectiveDueDateExpr()) })
      .from(booking)
      .innerJoin(transaction, eq(booking.transaction_id, transaction.id))
      .innerJoin(clientTable, eq(transaction.client_id, clientTable.id))
      .leftJoin(bookingDepartureChecks, eq(bookingDepartureChecks.bookingId, booking.id))
      .leftJoin(bookingBalanceState, eq(bookingBalanceState.bookingId, booking.id))
      .leftJoin(
        org_tour_operator,
        and(eq(org_tour_operator.tour_operator_id, booking.main_tour_operator_id), eq(org_tour_operator.org_id, f.orgId)),
      )
      .leftJoin(money.join, sql`true`)
      .where(and(departureWhere(f), money.owing)));
  },

  /** One page of the Tickets list: filtered and searched in SQL, travel date then name then booking id. */
  async findTicketsPage(f: TicketsPageFilter): Promise<RawPage> {
    return selectPage({
      orgId: f.orgId,
      where: and(...ticketsConds(f)) as SQL,
      orderBy: travelThenNameOrder(),
      limit: f.limit,
      offset: f.offset,
    });
  },

  /** Ids of every live booking in the filter (no joins beyond the scope), for the read-side sync. */
  async listBookingIds(f: DepartureFilter): Promise<string[]> {
    const rows = await guardMigrated(() => db
      .select({ id: booking.id })
      .from(booking)
      .innerJoin(transaction, eq(booking.transaction_id, transaction.id))
      .innerJoin(clientTable, eq(transaction.client_id, clientTable.id))
      .where(departureWhere(f)));
    return rows.map((r) => r.id);
  },

  /**
   * The counts of the whole scope (live bookings travelling from `todayYmd`) for the Tickets and Balances tabs, and the
   * distinct main operator names. Missing checks read as not done / not paid, as in toDepartureRow.
   */
  async findFacets(f: DepartureAccess & { todayYmd: string }): Promise<FacetsRaw> {
    const where = departureWhere({ orgId: f.orgId, branchId: f.branchId, fromYmd: f.todayYmd, toExclYmd: null });
    const completed = bookingDepartureChecks.completed;
    const money = moneyRules();
    const dueNow = dueNowExpr(f.todayYmd, money.owing);
    const [counts] = await guardMigrated(() => db
      .select({
        total: sql<number>`COUNT(*)::int`,
        done: sql<number>`(COUNT(*) FILTER (WHERE ${completed} IS TRUE))::int`,
        noPassport: sql<number>`(COUNT(*) FILTER (WHERE ${completed} IS NOT TRUE AND ${bookingDepartureChecks.passportInfo} IS NOT TRUE))::int`,
        leavingSoon: sql<number>`(COUNT(*) FILTER (WHERE ${completed} IS NOT TRUE AND ${booking.travel_date} <= (${f.todayYmd}::date + 3)))::int`,
        paid: sql<number>`(COUNT(*) FILTER (WHERE ${money.fullyPaid}))::int`,
        dueNow: sql<number>`(COUNT(*) FILTER (WHERE ${dueNow}))::int`,
      })
      .from(booking)
      .innerJoin(transaction, eq(booking.transaction_id, transaction.id))
      .innerJoin(clientTable, eq(transaction.client_id, clientTable.id))
      .leftJoin(bookingDepartureChecks, eq(bookingDepartureChecks.bookingId, booking.id))
      .leftJoin(bookingBalanceState, eq(bookingBalanceState.bookingId, booking.id))
      .leftJoin(
        org_tour_operator,
        and(eq(org_tour_operator.tour_operator_id, booking.main_tour_operator_id), eq(org_tour_operator.org_id, f.orgId)),
      )
      .leftJoin(money.join, sql`true`)
      .where(where));
    const names = await guardMigrated(() => db
      .selectDistinct({ name: tour_operator.name })
      .from(booking)
      .innerJoin(transaction, eq(booking.transaction_id, transaction.id))
      .innerJoin(clientTable, eq(transaction.client_id, clientTable.id))
      .innerJoin(tour_operator, eq(tour_operator.id, booking.main_tour_operator_id))
      .where(where));
    const total = Number(counts?.total ?? 0);
    const done = Number(counts?.done ?? 0);
    const paid = Number(counts?.paid ?? 0);
    const due = Number(counts?.dueNow ?? 0);
    return {
      ticketCounts: {
        total, done, todo: total - done,
        noPassport: Number(counts?.noPassport ?? 0),
        leavingSoon: Number(counts?.leavingSoon ?? 0),
      },
      balanceCounts: { total, paid, unpaid: total - paid, dueNow: due, notDueYet: total - paid - due },
      operatorNames: names.map((n) => n.name).filter((n): n is string => !!n && n.trim() !== ""),
    };
  },

  /** One in-scope booking (no date bound), or null when it is outside the filter. */
  async findRow(f: DepartureFilter & { bookingId: string }): Promise<DepartureRawRow | null> {
    const rows = await departuresRepository.listRows(f);
    return rows[0] ?? null;
  },

  /** The full stored rows (derived flags and pick-up details included) for these bookings; a booking with no row is absent. */
  async findStates(bookingIds: string[]): Promise<Map<string, ChecksState>> {
    const out = new Map<string, ChecksState>();
    if (bookingIds.length === 0) return out;
    const rows = await guardMigrated(() => db
      .select({ bookingId: bookingDepartureChecks.bookingId, ...STATE_COLUMNS })
      .from(bookingDepartureChecks)
      .where(inArray(bookingDepartureChecks.bookingId, bookingIds)));
    for (const { bookingId, ...rest } of rows) out.set(bookingId, toState(rest));
    return out;
  },

  /**
   * Inside a transaction: create the row when missing, then read it with a row lock (FOR UPDATE) so two writers of
   * the same booking run one after the other.
   */
  async lockState(orgId: string, bookingId: string): Promise<ChecksState> {
    await guardMigrated(() => db.insert(bookingDepartureChecks).values({ bookingId, orgId }).onConflictDoNothing());
    const [row] = await guardMigrated(() => db
      .select(STATE_COLUMNS)
      .from(bookingDepartureChecks)
      .where(eq(bookingDepartureChecks.bookingId, bookingId))
      .for("update"));
    return toState(row);
  },

  /** Writes only the given columns (plus the stamp when there is one). The row must exist (see lockState). */
  async writeState(bookingId: string, patch: ChecksPatch, stamp: CheckStamp | null): Promise<void> {
    const stampCols = stamp
      ? { lastChangeBy: stamp.by, lastChangeByName: stamp.byName, lastChangeAt: stamp.at, lastChangeWhat: stamp.what }
      : {};
    if (Object.keys(patch).length === 0 && !stamp) return;
    await guardMigrated(() => db
      .update(bookingDepartureChecks)
      .set({ ...patch, ...stampCols, updatedAt: sql`now()` })
      .where(eq(bookingDepartureChecks.bookingId, bookingId)));
  },

  async findUserName(userId: string): Promise<string | null> {
    const [row] = await db.select({ name: user.name }).from(user).where(eq(user.id, userId)).limit(1);
    return row?.name ?? null;
  },

  /**
   * Insert the checks row on the first tick, else update ONLY the keys in `patch` plus the stamp, so
   * two people ticking different boxes at once do not overwrite each other.
   */
  async upsertCheck(
    orgId: string,
    bookingId: string,
    patch: Partial<DepartureChecks>,
    stamp: CheckStamp,
  ): Promise<StoredChecks> {
    const stampCols = {
      lastChangeBy: stamp.by,
      lastChangeByName: stamp.byName,
      lastChangeAt: stamp.at,
      lastChangeWhat: stamp.what,
    };
    // Completing is decided in the same statement as the write: it only sticks while all four checks
    // are ticked, so a concurrent untick cannot be overwritten into an inconsistent row. A first
    // insert has the four at false, so it never starts completed.
    const completing = patch.completed === true;
    const insertPatch = completing ? { ...patch, completed: false } : patch;
    const updatePatch = completing
      ? { ...patch, completed: sql`${bookingDepartureChecks.checkIn} AND ${bookingDepartureChecks.ticketsInHouse} AND ${bookingDepartureChecks.passportInfo} AND ${bookingDepartureChecks.ticketsPickUp}` }
      : patch;
    const [row] = await guardMigrated(() => db
      .insert(bookingDepartureChecks)
      .values({ bookingId, orgId, ...insertPatch, ...stampCols })
      .onConflictDoUpdate({
        target: bookingDepartureChecks.bookingId,
        set: { ...updatePatch, ...stampCols, updatedAt: sql`now()` },
      })
      .returning({
        checkIn: bookingDepartureChecks.checkIn,
        ticketsInHouse: bookingDepartureChecks.ticketsInHouse,
        passportInfo: bookingDepartureChecks.passportInfo,
        ticketsPickUp: bookingDepartureChecks.ticketsPickUp,
        completed: bookingDepartureChecks.completed,
        fullyPaid: bookingDepartureChecks.fullyPaid,
        lastChangeBy: bookingDepartureChecks.lastChangeBy,
        lastChangeByName: bookingDepartureChecks.lastChangeByName,
        lastChangeAt: bookingDepartureChecks.lastChangeAt,
        lastChangeWhat: bookingDepartureChecks.lastChangeWhat,
      }));
    return row;
  },
};
