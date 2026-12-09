import { and, asc, eq, inArray, sql } from "drizzle-orm";
import { AppError } from "../../utils/error-handler";
import { db } from "../../config/database";
import { booking, bookingDepartureChecks, clientTable, org_tour_operator, tour_operator, transaction, user } from "@shared/schema";
import { departureWhere, destinationExpr } from "./departures.sql";
import type { BalanceCandidate, CheckStamp, ChecksPatch, ChecksState, DepartureChecks, DepartureFilter, DepartureRawRow, StoredChecks } from "./departures.types";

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

/** Reads and the one write for the departures checklist. Every read starts from departureWhere (org first). */
export const departuresRepository = {
  /** Live bookings in the filter, soonest first then by client name. A booking with no checks row reads as nulls. */
  async listRows(f: DepartureFilter): Promise<DepartureRawRow[]> {
    const query = db
      .select({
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
        fullyPaid: bookingDepartureChecks.fullyPaid,
        lastChangeBy: bookingDepartureChecks.lastChangeBy,
        lastChangeByName: bookingDepartureChecks.lastChangeByName,
        lastChangeAt: bookingDepartureChecks.lastChangeAt,
        lastChangeWhat: bookingDepartureChecks.lastChangeWhat,
        balanceDueWeeks: org_tour_operator.balance_due_weeks,
      })
      .from(booking)
      .innerJoin(transaction, eq(booking.transaction_id, transaction.id))
      .innerJoin(clientTable, eq(transaction.client_id, clientTable.id))
      .leftJoin(tour_operator, eq(tour_operator.id, booking.main_tour_operator_id))
      .leftJoin(bookingDepartureChecks, eq(bookingDepartureChecks.bookingId, booking.id))
      .leftJoin(
        org_tour_operator,
        and(eq(org_tour_operator.tour_operator_id, booking.main_tour_operator_id), eq(org_tour_operator.org_id, f.orgId)),
      )
      .where(departureWhere(f))
      .orderBy(
        asc(booking.travel_date),
        asc(sql`lower(${clientTable.firstName} || ' ' || ${clientTable.surename})`),
        asc(booking.id),
      );
    return guardMigrated(() => (f.limit ? query.limit(f.limit) : query));
  },

  /**
   * Live bookings from `fromYmd` on that are not ticked fully paid, each with the balance-due weeks of its main
   * operator in this organisation (null when there is no operator or no org_tour_operator row).
   */
  async listBalanceCandidates(f: DepartureFilter): Promise<BalanceCandidate[]> {
    return guardMigrated(() => db
      .select({ travelDate: booking.travel_date, balanceDueWeeks: org_tour_operator.balance_due_weeks })
      .from(booking)
      .innerJoin(transaction, eq(booking.transaction_id, transaction.id))
      .innerJoin(clientTable, eq(transaction.client_id, clientTable.id))
      .leftJoin(bookingDepartureChecks, eq(bookingDepartureChecks.bookingId, booking.id))
      .leftJoin(
        org_tour_operator,
        and(eq(org_tour_operator.tour_operator_id, booking.main_tour_operator_id), eq(org_tour_operator.org_id, f.orgId)),
      )
      .where(and(departureWhere(f), sql`${bookingDepartureChecks.fullyPaid} IS NOT TRUE`)));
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
