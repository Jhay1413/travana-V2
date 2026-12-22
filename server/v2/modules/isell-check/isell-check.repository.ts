import { and, desc, eq, inArray, lt, sql } from "drizzle-orm";
import { db, withDbTransaction } from "../../config/database";
import { booking, bookingIsellChecks, clientTable, transaction } from "@shared/schema";
import type { BookingIsellCheckRow, InsertBookingIsellCheck } from "@shared/schema";
import { liveBookingConds } from "../../utils/live-booking";
import type { BookingMatch } from "./isell-check.types";

const matchColumns = {
  bookingId: booking.id,
  haysRef: booking.hays_ref,
  partySize: sql<number>`(${booking.adult} + ${booking.child} + ${booking.infant})`,
};

type MatchRow = { bookingId: string; haysRef: string; partySize: number };
const toMatch = (r: MatchRow): BookingMatch => ({ bookingId: r.bookingId, haysRef: r.haysRef, partySize: Number(r.partySize) });

/** A check ready to store: the same as the table insert, with checkedAt known to be a Date (the stale guard compares it). */
export type NewIsellCheck = Omit<InsertBookingIsellCheck, "checkedAt"> & { checkedAt: Date };

export const isellCheckRepository = {
  /** The newest check of every booking (one row per booking), for the one-off payments backfill. */
  async listLatestPerBooking(): Promise<BookingIsellCheckRow[]> {
    return db
      .selectDistinctOn([bookingIsellChecks.bookingId])
      .from(bookingIsellChecks)
      .orderBy(bookingIsellChecks.bookingId, desc(bookingIsellChecks.checkedAt));
  },

  /** Remembers iSell's own id of the booking (a shortcut for the reader; every read re-verifies the page). */
  async cacheIsellBookingId(bookingId: string, isellBookingId: string): Promise<void> {
    await db.update(booking).set({ isell_booking_id: isellBookingId }).where(eq(booking.id, bookingId));
  },

  /** Runs `fn` in one database transaction (nested calls, like insertIfNewest's own, join it). */
  inTransaction<T>(fn: () => Promise<T>): Promise<T> {
    return withDbTransaction(fn);
  },

  /**
   * Live bookings (not lost, active, real deal) of THIS agency carrying this canonical HAY ref. The agency comes from the
   * client, like Balances: another agency's booking with the same ref is never returned.
   */
  async findLiveByHaysRef(orgId: string, haysRef: string): Promise<BookingMatch[]> {
    const rows = await db
      .select(matchColumns)
      .from(booking)
      .innerJoin(transaction, eq(booking.transaction_id, transaction.id))
      .innerJoin(clientTable, eq(transaction.client_id, clientTable.id))
      .where(and(eq(clientTable.orgId, orgId), eq(booking.hays_ref, haysRef), ...liveBookingConds()));
    return rows.map(toMatch);
  },

  /** The booking if it is live and in this agency (used to confirm a booking a request points at). */
  async findLiveInOrg(orgId: string, bookingIds: string[]): Promise<BookingMatch[]> {
    if (bookingIds.length === 0) return [];
    const rows = await db
      .select(matchColumns)
      .from(booking)
      .innerJoin(transaction, eq(booking.transaction_id, transaction.id))
      .innerJoin(clientTable, eq(transaction.client_id, clientTable.id))
      .where(and(eq(clientTable.orgId, orgId), inArray(booking.id, bookingIds), ...liveBookingConds()));
    return rows.map(toMatch);
  },

  /**
   * Stores a check only when it is newer than every check already stored for the booking (equal counts as not newer, so a
   * replayed push is stale too). Two concurrent pushes cannot both pass: the booking row is locked (FOR NO KEY UPDATE,
   * which does not block anything else touching the booking) so the second push re-reads the first one's commit before it
   * decides. Returns null when stale; `first` is true when it is the booking's first check.
   */
  async insertIfNewest(data: NewIsellCheck): Promise<{ id: string; first: boolean } | null> {
    return withDbTransaction(async () => {
      await db.select({ id: booking.id }).from(booking).where(eq(booking.id, data.bookingId)).for("no key update");
      const [newest] = await db
        .select({ checkedAt: bookingIsellChecks.checkedAt })
        .from(bookingIsellChecks)
        .where(eq(bookingIsellChecks.bookingId, data.bookingId))
        .orderBy(desc(bookingIsellChecks.checkedAt))
        .limit(1);
      if (newest && newest.checkedAt.getTime() >= data.checkedAt.getTime()) return null;
      // received_at is the moment of THIS insert (clock_timestamp), not the transaction start (now()), so it follows the
      // order the row locks serialised the pushes in.
      const [row] = await db.insert(bookingIsellChecks).values({ ...data, receivedAt: sql`clock_timestamp()` }).returning({ id: bookingIsellChecks.id });
      return { id: row.id, first: !newest };
    });
  },

  async latestForBooking(orgId: string, bookingId: string): Promise<BookingIsellCheckRow | null> {
    const [row] = await db
      .select()
      .from(bookingIsellChecks)
      .where(and(eq(bookingIsellChecks.bookingId, bookingId), eq(bookingIsellChecks.orgId, orgId)))
      .orderBy(desc(bookingIsellChecks.checkedAt))
      .limit(1);
    return row ?? null;
  },

  /** Checks of one booking not older than `since`, newest first. */
  async listForBooking(orgId: string, bookingId: string, since: Date, limit = 200): Promise<BookingIsellCheckRow[]> {
    return db
      .select()
      .from(bookingIsellChecks)
      .where(and(eq(bookingIsellChecks.bookingId, bookingId), eq(bookingIsellChecks.orgId, orgId), sql`${bookingIsellChecks.checkedAt} >= ${since.toISOString()}`))
      .orderBy(desc(bookingIsellChecks.checkedAt))
      .limit(limit);
  },

  /** How many checks each of these agencies had stored on the London day `ymd` (by receipt time): the platform daily cap. */
  async countReceivedOnDay(orgIds: string[], ymd: string): Promise<Map<string, number>> {
    const out = new Map<string, number>();
    if (orgIds.length === 0) return out;
    const rows = await db
      .select({ orgId: bookingIsellChecks.orgId, n: sql<number>`COUNT(*)::int` })
      .from(bookingIsellChecks)
      .where(and(inArray(bookingIsellChecks.orgId, orgIds), sql`((${bookingIsellChecks.receivedAt}) AT TIME ZONE 'Europe/London')::date = ${ymd}::date`))
      .groupBy(bookingIsellChecks.orgId);
    for (const r of rows) out.set(r.orgId, Number(r.n));
    return out;
  },

  /** When the agency's newest check was taken (Grok's clock), or null when it has none. */
  async latestCheckedAtForOrg(orgId: string): Promise<Date | null> {
    const [row] = await db
      .select({ at: sql<Date | null>`MAX(${bookingIsellChecks.checkedAt})` })
      .from(bookingIsellChecks)
      .where(eq(bookingIsellChecks.orgId, orgId));
    return row?.at ? new Date(row.at) : null;
  },

  /** Deletes checks taken before `cutoff` (the 24-month retention). Returns how many. */
  async purgeOlderThan(cutoff: Date): Promise<number> {
    const rows = await db
      .delete(bookingIsellChecks)
      .where(lt(bookingIsellChecks.checkedAt, cutoff))
      .returning({ id: bookingIsellChecks.id });
    return rows.length;
  },
};
