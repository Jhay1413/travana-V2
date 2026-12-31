import { and, asc, eq, gt, gte, inArray, isNotNull, isNull, lt, lte, notExists, or, sql, type SQLWrapper } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { db, withDbTransaction } from "../../config/database";
import { booking, bookingIsellCheckRequests, bookingIsellChecks, orgIsellSettings, organization, transaction } from "@shared/schema";
import type { BookingIsellCheckRequestRow, InsertBookingIsellCheckRequest, IsellDispatchStatus } from "@shared/schema";
import { liveBookingConds } from "../../utils/live-booking";
import { orgByoGrokCond, orgNotBillingLockedCond, orgPlanAllowsIsellCond, orgPlatformCond, orgReaderCond, orgUsesGrokCond } from "./isell-check-grok-enabled.repository";
import type { IsellPlatformStatus } from "@shared/isell-check/isell-settings.contract";
import type { ClaimedReaderJob, ClaimReaderOptions, DispatchableRequest, OpenRequest, PlatformJob, PlatformJobRecord } from "./isell-check.types";

/** Splits a long id list so one query never carries thousands of parameters. */
function chunk<T>(items: T[], size = 1000): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}

/** Not fulfilled and not given up on. */
const openCond = and(isNull(bookingIsellCheckRequests.fulfilledAt), isNull(bookingIsellCheckRequests.expiredAt));

/**
 * What a request must satisfy for the platform Grok Bot to be asked about it: open, its booking live and not yet departed,
 * the agency active, on the platform mode and CONNECTED (a paused or not-connected agency is left out: its requests wait),
 * its plan has the feature and billing has not locked it.
 */
function platformReadyConds(todayYmd: string) {
  return [
    openCond,
    eq(organization.isActive, true),
    orgPlatformCond(bookingIsellCheckRequests.orgId, ["connected"], true),
    orgPlanAllowsIsellCond(bookingIsellCheckRequests.orgId),
    orgNotBillingLockedCond(bookingIsellCheckRequests.orgId),
    gte(booking.travel_date, todayYmd),
    ...liveBookingConds(),
  ];
}

/** Most jobs of one agency one list_platform_jobs call can carry (the contract's call maximum). */
const PLATFORM_PER_ORG_MAX = 200;

/**
 * The platform-ready requests, numbered per agency (oldest first) with the room the agency has left today:
 * least(per-call maximum, daily cap minus the checks it already had today in London). "rn <= room" is the cap, applied in SQL
 * so one big agency can never push the others out of the rows read.
 */
function rankedPlatformJobs(todayYmd: string, perOrgMax: number) {
  const todayCounts = db
    .select({ orgId: bookingIsellChecks.orgId, n: sql<number>`COUNT(*)::int`.as("n") })
    .from(bookingIsellChecks)
    .where(sql`((${bookingIsellChecks.receivedAt}) AT TIME ZONE 'Europe/London')::date = ${todayYmd}::date`)
    .groupBy(bookingIsellChecks.orgId)
    .as("today_counts");
  return db
    .select({
      id: bookingIsellCheckRequests.id,
      orgId: bookingIsellCheckRequests.orgId,
      orgName: organization.name,
      vaultLabel: orgIsellSettings.vaultLabel,
      dailyCap: orgIsellSettings.dailyCap,
      haysRef: bookingIsellCheckRequests.haysRef,
      reason: bookingIsellCheckRequests.reason,
      targetDate: bookingIsellCheckRequests.targetDate,
      firstRequestedOn: bookingIsellCheckRequests.firstRequestedOn,
      createdAt: bookingIsellCheckRequests.createdAt,
      rn: sql<number>`row_number() over (partition by ${bookingIsellCheckRequests.orgId} order by ${bookingIsellCheckRequests.firstRequestedOn}, ${bookingIsellCheckRequests.createdAt}, ${bookingIsellCheckRequests.id})`.as("rn"),
      room: sql<number>`least(${perOrgMax}::int, ${orgIsellSettings.dailyCap} - coalesce(${todayCounts.n}, 0))`.as("room"),
    })
    .from(bookingIsellCheckRequests)
    .innerJoin(booking, eq(booking.id, bookingIsellCheckRequests.bookingId))
    .innerJoin(transaction, eq(transaction.id, booking.transaction_id))
    .innerJoin(organization, eq(organization.id, bookingIsellCheckRequests.orgId))
    .innerJoin(orgIsellSettings, eq(orgIsellSettings.orgId, bookingIsellCheckRequests.orgId))
    .leftJoin(todayCounts, eq(todayCounts.orgId, bookingIsellCheckRequests.orgId))
    .where(and(...platformReadyConds(todayYmd)))
    .as("ranked");
}

const toOpen = (r: BookingIsellCheckRequestRow): OpenRequest => ({
  id: r.id,
  bookingId: r.bookingId,
  haysRef: r.haysRef,
  reason: r.reason,
  targetDate: r.targetDate,
  firstRequestedOn: r.firstRequestedOn,
});

// "awaiting_confirm" is a legacy status (a Super Admin approval step that no longer exists): such an agency is readable as soon as it has a trading name.
const READER_READY_STATUSES: IsellPlatformStatus[] = ["connected", "awaiting_confirm"];

export const isellCheckRequestRepository = {
  /**
   * Records "Travana asked about this booking, for this reason, for this date" once. The same (booking, reason, target
   * date) again changes nothing and returns null; a new one returns the row.
   */
  async insertIfAbsent(data: InsertBookingIsellCheckRequest): Promise<BookingIsellCheckRequestRow | null> {
    const [row] = await db
      .insert(bookingIsellCheckRequests)
      .values(data)
      .onConflictDoNothing({ target: [bookingIsellCheckRequests.bookingId, bookingIsellCheckRequests.reason, bookingIsellCheckRequests.targetDate] })
      .returning();
    return row ?? null;
  },

  /**
   * "Check iSell now": one manual row per booking per London day (the unique key). Pressed again the same day it is
   * reopened instead of failing: attempts back to 0, no longer expired or fulfilled, and created_at moves to now (it is the
   * "last requested" time the 10-minute limit reads).
   */
  async upsertManual(data: { orgId: string; bookingId: string; haysRef: string; todayYmd: string; now: Date; dispatchStatus?: IsellDispatchStatus }): Promise<BookingIsellCheckRequestRow> {
    // created_at is written from the app server's clock (the one that applies the 10-minute limit and that the browser is
    // compared with), not the database's now(), so a database container with a drifting clock cannot skew either.
    const [row] = await db
      .insert(bookingIsellCheckRequests)
      .values({ orgId: data.orgId, bookingId: data.bookingId, haysRef: data.haysRef, reason: "manual", targetDate: data.todayYmd, firstRequestedOn: data.todayYmd, createdAt: data.now, dispatchStatus: data.dispatchStatus ?? "not_configured" })
      .onConflictDoUpdate({
        target: [bookingIsellCheckRequests.bookingId, bookingIsellCheckRequests.reason, bookingIsellCheckRequests.targetDate],
        set: {
          haysRef: data.haysRef,
          attempts: 0,
          expiredAt: null,
          fulfilledAt: null,
          fulfilledCheckId: null,
          lastDispatchedAt: null,
          dispatchStatus: data.dispatchStatus ?? "not_configured",
          lastErrorCode: null,
          // Pressed again: any old claim (a crashed run's, or one still running) is dropped so the worker takes it afresh.
          claimedAt: null,
          claimedBy: null,
          createdAt: data.now,
        },
      })
      .returning();
    return row;
  },

  /** When this booking was last requested by hand, or null. */
  async latestManualRequestAt(bookingId: string): Promise<Date | null> {
    const [row] = await db
      .select({ at: sql<Date | null>`MAX(${bookingIsellCheckRequests.createdAt})` })
      .from(bookingIsellCheckRequests)
      .where(and(eq(bookingIsellCheckRequests.bookingId, bookingId), eq(bookingIsellCheckRequests.reason, "manual")));
    return row?.at ? new Date(row.at) : null;
  },

  /** Of these bookings, the ones requested by hand at or after `since` (the 10-minute limit, in bulk). */
  async recentManualRequestBookingIds(bookingIds: string[], since: Date): Promise<Set<string>> {
    const found = new Set<string>();
    for (const part of chunk(bookingIds)) {
      const rows = await db
        .selectDistinct({ bookingId: bookingIsellCheckRequests.bookingId })
        .from(bookingIsellCheckRequests)
        .where(and(inArray(bookingIsellCheckRequests.bookingId, part), eq(bookingIsellCheckRequests.reason, "manual"), gte(bookingIsellCheckRequests.createdAt, since)));
      for (const r of rows) found.add(r.bookingId);
    }
    return found;
  },

  /**
   * Of these bookings, the ones with a FINISHED iSell check on this London day: a stored check taken today (booking_isell_checks.checked_at)
   * or a request fulfilled today (booking_isell_check_requests.fulfilled_at). An open or failed request does not count.
   */
  async checkedTodayBookingIds(bookingIds: string[], todayYmd: string): Promise<Set<string>> {
    const found = new Set<string>();
    const londonDay = (col: SQLWrapper) => sql`to_char(${col} AT TIME ZONE 'Europe/London', 'YYYY-MM-DD')`;
    for (const part of chunk(bookingIds)) {
      const [checks, fulfilled] = await Promise.all([
        db
          .selectDistinct({ bookingId: bookingIsellChecks.bookingId })
          .from(bookingIsellChecks)
          .where(and(inArray(bookingIsellChecks.bookingId, part), sql`${londonDay(bookingIsellChecks.checkedAt)} = ${todayYmd}`)),
        db
          .selectDistinct({ bookingId: bookingIsellCheckRequests.bookingId })
          .from(bookingIsellCheckRequests)
          .where(and(inArray(bookingIsellCheckRequests.bookingId, part), isNotNull(bookingIsellCheckRequests.fulfilledAt), sql`${londonDay(bookingIsellCheckRequests.fulfilledAt)} = ${todayYmd}`)),
      ]);
      for (const r of [...checks, ...fulfilled]) found.add(r.bookingId);
    }
    return found;
  },

  /** Of these bookings, the ones with a request still waiting to be answered (not fulfilled, not given up on). */
  async openRequestBookingIds(bookingIds: string[]): Promise<Set<string>> {
    const found = new Set<string>();
    for (const part of chunk(bookingIds)) {
      const rows = await db
        .selectDistinct({ bookingId: bookingIsellCheckRequests.bookingId })
        .from(bookingIsellCheckRequests)
        .where(and(inArray(bookingIsellCheckRequests.bookingId, part), openCond));
      for (const r of rows) found.add(r.bookingId);
    }
    return found;
  },

  /**
   * How many bookings of the agency had a check requested on this London day, from any source (bulk press, single press,
   * automatic). A booking counts once. created_at moves to "now" when a request is pressed again, so it counts that day.
   */
  async countRequestedOnDay(orgId: string, todayYmd: string): Promise<number> {
    const [row] = await db
      .select({ n: sql<number>`COUNT(DISTINCT ${bookingIsellCheckRequests.bookingId})::int` })
      .from(bookingIsellCheckRequests)
      .where(and(eq(bookingIsellCheckRequests.orgId, orgId), sql`((${bookingIsellCheckRequests.createdAt}) AT TIME ZONE 'Europe/London')::date = ${todayYmd}::date`));
    return Number(row?.n ?? 0);
  },

  /** Makes two bulk presses of one agency take turns (held until the surrounding transaction ends), so both cannot use the same room. */
  async lockBulkPress(orgId: string): Promise<void> {
    await db.execute(sql`select pg_advisory_xact_lock(hashtext(${`isell-check-all:${orgId}`}))`);
  },

  /**
   * upsertManual for many bookings of one agency at once (same reopen rule as the single one), in batches of 500 rows. Returns how many
   * rows were written.
   */
  async upsertManualMany(orgId: string, items: { bookingId: string; haysRef: string }[], todayYmd: string, now: Date): Promise<number> {
    let written = 0;
    for (const part of chunk(items, 500)) {
      const rows = await db
        .insert(bookingIsellCheckRequests)
        .values(part.map((i) => ({ orgId, bookingId: i.bookingId, haysRef: i.haysRef, reason: "manual" as const, targetDate: todayYmd, firstRequestedOn: todayYmd, createdAt: now, dispatchStatus: "reader" as const })))
        .onConflictDoUpdate({
          target: [bookingIsellCheckRequests.bookingId, bookingIsellCheckRequests.reason, bookingIsellCheckRequests.targetDate],
          set: {
            haysRef: sql`excluded.hays_ref`,
            attempts: 0,
            expiredAt: null,
            fulfilledAt: null,
            fulfilledCheckId: null,
            lastDispatchedAt: null,
            dispatchStatus: "reader",
            lastErrorCode: null,
            claimedAt: null,
            claimedBy: null,
            createdAt: now,
          },
        })
        .returning({ id: bookingIsellCheckRequests.id });
      written += rows.length;
    }
    return written;
  },

  /** The agency has an unrevoked iSell token or an enabled routine. */
  async isGrokSetUp(orgId: string): Promise<boolean> {
    const rows = await db
      .select({ one: organization.id })
      .from(organization)
      .where(and(eq(organization.id, orgId), orgUsesGrokCond(organization.id)))
      .limit(1);
    return rows.length > 0;
  },

  /** Open requests of this agency for one HAY ref (oldest first). */
  async findOpenByRef(orgId: string, haysRef: string): Promise<OpenRequest[]> {
    const rows = await db
      .select()
      .from(bookingIsellCheckRequests)
      .where(and(eq(bookingIsellCheckRequests.orgId, orgId), eq(bookingIsellCheckRequests.haysRef, haysRef), openCond))
      .orderBy(asc(bookingIsellCheckRequests.firstRequestedOn), asc(bookingIsellCheckRequests.createdAt));
    return rows.map(toOpen);
  },

  /**
   * What Grok should check now: this agency's open requests on bookings that are still live and have not yet departed
   * (travel date on or after the London day `todayYmd`). No names.
   */
  async listOpenForOrg(orgId: string, todayYmd: string): Promise<OpenRequest[]> {
    const rows = await db
      .select({ r: bookingIsellCheckRequests })
      .from(bookingIsellCheckRequests)
      .innerJoin(booking, eq(booking.id, bookingIsellCheckRequests.bookingId))
      .innerJoin(transaction, eq(transaction.id, booking.transaction_id))
      .where(and(eq(bookingIsellCheckRequests.orgId, orgId), openCond, gte(booking.travel_date, todayYmd), ...liveBookingConds()))
      .orderBy(asc(bookingIsellCheckRequests.firstRequestedOn), asc(bookingIsellCheckRequests.haysRef));
    return rows.map((x) => toOpen(x.r));
  },

  /**
   * Open requests to ask Grok about today: the booking is still live and its agency active, fewer than `maxAttempts`
   * asks so far, and not already asked on this London day.
   */
  async listDispatchable(todayYmd: string, maxAttempts: number): Promise<DispatchableRequest[]> {
    const rows = await db
      .select({ r: bookingIsellCheckRequests })
      .from(bookingIsellCheckRequests)
      .innerJoin(booking, eq(booking.id, bookingIsellCheckRequests.bookingId))
      .innerJoin(transaction, eq(transaction.id, booking.transaction_id))
      .innerJoin(organization, eq(organization.id, bookingIsellCheckRequests.orgId))
      .where(
        and(
          openCond,
          eq(organization.isActive, true),
          // Same filters as the selection: only agencies whose OWN Grok Bot reads iSell (platform-mode agencies are woken by
          // the one platform call instead), on a plan that has the feature, and none that billing has locked.
          orgByoGrokCond(bookingIsellCheckRequests.orgId),
          orgPlanAllowsIsellCond(bookingIsellCheckRequests.orgId),
          orgNotBillingLockedCond(bookingIsellCheckRequests.orgId),
          lt(bookingIsellCheckRequests.attempts, maxAttempts),
          or(isNull(bookingIsellCheckRequests.lastDispatchedAt), sql`((${bookingIsellCheckRequests.lastDispatchedAt}) AT TIME ZONE 'Europe/London')::date < ${todayYmd}::date`),
          gte(booking.travel_date, todayYmd),
          ...liveBookingConds(),
        ),
      )
      .orderBy(asc(bookingIsellCheckRequests.orgId), asc(bookingIsellCheckRequests.haysRef));
    return rows.map(({ r }) => ({ id: r.id, orgId: r.orgId, haysRef: r.haysRef, reason: r.reason, targetDate: r.targetDate }));
  },

  /** Records one more ask (once a day) and how it went. */
  async markDispatched(ids: string[], status: IsellDispatchStatus): Promise<void> {
    if (ids.length === 0) return;
    await db
      .update(bookingIsellCheckRequests)
      .set({ attempts: sql`${bookingIsellCheckRequests.attempts} + 1`, lastDispatchedAt: sql`now()`, dispatchStatus: status })
      .where(inArray(bookingIsellCheckRequests.id, ids));
  },

  /**
   * Gives up on open requests that were asked `maxAttempts` times, the last ask on an EARLIER London day (it has had a
   * full day to be answered): they become "no reply". Returns how many.
   */
  async expireExhausted(todayYmd: string, maxAttempts: number): Promise<number> {
    const rows = await db
      .update(bookingIsellCheckRequests)
      .set({ expiredAt: sql`now()` })
      .where(
        and(
          openCond,
          gte(bookingIsellCheckRequests.attempts, maxAttempts),
          sql`((${bookingIsellCheckRequests.lastDispatchedAt}) AT TIME ZONE 'Europe/London')::date < ${todayYmd}::date`,
        ),
      )
      .returning({ id: bookingIsellCheckRequests.id });
    return rows.length;
  },

  /**
   * Open requests whose booking is no longer live (lost, switched off, test deal) or has already departed can never be
   * answered usefully: they are closed (expired_at set; there is no separate reason column). Returns how many.
   */
  async expireNonLive(todayYmd: string): Promise<number> {
    const stillLive = db
      .select({ one: booking.id })
      .from(booking)
      .innerJoin(transaction, eq(transaction.id, booking.transaction_id))
      .where(and(eq(booking.id, bookingIsellCheckRequests.bookingId), gte(booking.travel_date, todayYmd), ...liveBookingConds()));
    const rows = await db
      .update(bookingIsellCheckRequests)
      .set({ expiredAt: sql`now()` })
      .where(and(openCond, notExists(stillLive)))
      .returning({ id: bookingIsellCheckRequests.id });
    return rows.length;
  },

  /**
   * How many requests of this agency are waiting for Grok, and how many were given up on ("no reply") in the last 30 days.
   * Only bookings that are live and not yet departed count (`todayYmd` is the London day).
   */
  async countsForOrg(orgId: string, todayYmd: string): Promise<{ pending: number; noReply: number }> {
    const [row] = await db
      .select({
        pending: sql<number>`COUNT(*) FILTER (WHERE ${bookingIsellCheckRequests.fulfilledAt} IS NULL AND ${bookingIsellCheckRequests.expiredAt} IS NULL)`,
        noReply: sql<number>`COUNT(*) FILTER (WHERE ${bookingIsellCheckRequests.fulfilledAt} IS NULL AND ${bookingIsellCheckRequests.expiredAt} >= now() - interval '30 days')`,
      })
      .from(bookingIsellCheckRequests)
      .innerJoin(booking, eq(booking.id, bookingIsellCheckRequests.bookingId))
      .innerJoin(transaction, eq(transaction.id, booking.transaction_id))
      .where(and(eq(bookingIsellCheckRequests.orgId, orgId), gte(booking.travel_date, todayYmd), ...liveBookingConds()));
    return { pending: Number(row?.pending ?? 0), noReply: Number(row?.noReply ?? 0) };
  },

  /** Every request of a booking (open, fulfilled, expired), newest first. */
  async listForBooking(orgId: string, bookingId: string): Promise<BookingIsellCheckRequestRow[]> {
    return db
      .select()
      .from(bookingIsellCheckRequests)
      .where(and(eq(bookingIsellCheckRequests.orgId, orgId), eq(bookingIsellCheckRequests.bookingId, bookingId)))
      .orderBy(sql`${bookingIsellCheckRequests.targetDate} DESC`, sql`${bookingIsellCheckRequests.createdAt} DESC`);
  },

  /**
   * Marks the booking's open requests fulfilled by `checkId` when Travana first asked on or before `checkedOnYmd` (the
   * London date of the check). Returns the ids fulfilled.
   */
  async fulfilOpenForBooking(bookingId: string, checkId: string, checkedOnYmd: string): Promise<string[]> {
    const rows = await db
      .update(bookingIsellCheckRequests)
      .set({ fulfilledCheckId: checkId, fulfilledAt: sql`now()`, claimedAt: null, claimedBy: null })
      .where(and(eq(bookingIsellCheckRequests.bookingId, bookingId), openCond, lte(bookingIsellCheckRequests.firstRequestedOn, checkedOnYmd)))
      .returning({ id: bookingIsellCheckRequests.id });
    return rows.map((r) => r.id);
  },

  /**
   * Open requests of every platform-mode, connected agency (live, upcoming bookings only), oldest first within each agency,
   * with what the platform bot needs to log in: the agency name, its vault label and its daily cap. No customer data.
   * Bounded: `limit` rows at most.
   */
  async listPlatformOpen(todayYmd: string, limit: number, perOrgMax: number = PLATFORM_PER_ORG_MAX): Promise<PlatformJob[]> {
    const ranked = rankedPlatformJobs(todayYmd, perOrgMax);
    // First every agency's oldest request, then every agency's second, and so on: whatever the row limit cuts off is the
    // tail of the biggest queues, never a whole agency.
    const rows = await db
      .select()
      .from(ranked)
      .where(sql`${ranked.rn} <= ${ranked.room}`)
      .orderBy(asc(ranked.rn), asc(ranked.firstRequestedOn), asc(ranked.orgId), asc(ranked.id))
      .limit(limit);
    return rows.flatMap((r) =>
      r.vaultLabel
        ? [{ id: r.id, orgId: r.orgId, orgName: r.orgName, vaultLabel: r.vaultLabel, dailyCap: r.dailyCap, haysRef: r.haysRef, reason: r.reason, targetDate: r.targetDate, firstRequestedOn: r.firstRequestedOn }]
        : [],
    );
  },

  /**
   * How many requests wait for the platform bot: exactly the rows listPlatformOpen can return (ready agency with a vault
   * label, plan, billing, live booking, and inside the per-agency cap), so the wake payload and the admin figure agree.
   */
  async countPlatformOpen(todayYmd: string, perOrgMax: number = PLATFORM_PER_ORG_MAX): Promise<number> {
    const ranked = rankedPlatformJobs(todayYmd, perOrgMax);
    const [row] = await db.select({ n: sql<number>`COUNT(*)::int` }).from(ranked).where(sql`${ranked.rn} <= ${ranked.room}`);
    return Number(row?.n ?? 0);
  },

  /** The same rows, only those created or refreshed AFTER `since` (null = all): what the platform bot was not woken for. */
  async countPlatformOpenSince(todayYmd: string, since: Date | null, perOrgMax: number = PLATFORM_PER_ORG_MAX): Promise<number> {
    const ranked = rankedPlatformJobs(todayYmd, perOrgMax);
    const [row] = await db
      .select({ n: sql<number>`COUNT(*)::int` })
      .from(ranked)
      .where(since ? and(sql`${ranked.rn} <= ${ranked.room}`, gt(ranked.createdAt, since)) : sql`${ranked.rn} <= ${ranked.room}`);
    return Number(row?.n ?? 0);
  },

  /** The platform's counterpart of listDispatchable: platform-ready requests with attempts left, not yet asked today. */
  async listDispatchablePlatform(todayYmd: string, maxAttempts: number): Promise<DispatchableRequest[]> {
    const rows = await db
      .select({ r: bookingIsellCheckRequests })
      .from(bookingIsellCheckRequests)
      .innerJoin(booking, eq(booking.id, bookingIsellCheckRequests.bookingId))
      .innerJoin(transaction, eq(transaction.id, booking.transaction_id))
      .innerJoin(organization, eq(organization.id, bookingIsellCheckRequests.orgId))
      .where(
        and(
          ...platformReadyConds(todayYmd),
          lt(bookingIsellCheckRequests.attempts, maxAttempts),
          or(isNull(bookingIsellCheckRequests.lastDispatchedAt), sql`((${bookingIsellCheckRequests.lastDispatchedAt}) AT TIME ZONE 'Europe/London')::date < ${todayYmd}::date`),
        ),
      )
      .orderBy(asc(bookingIsellCheckRequests.orgId), asc(bookingIsellCheckRequests.haysRef));
    return rows.map(({ r }) => ({ id: r.id, orgId: r.orgId, haysRef: r.haysRef, reason: r.reason, targetDate: r.targetDate }));
  },

  /** One request by id (any state), with its agency: the platform bot's job id. Null when unknown. */
  async findJobById(id: string): Promise<PlatformJobRecord | null> {
    const [row] = await db.select().from(bookingIsellCheckRequests).where(eq(bookingIsellCheckRequests.id, id)).limit(1);
    if (!row) return null;
    return { id: row.id, orgId: row.orgId, bookingId: row.bookingId, haysRef: row.haysRef, fulfilledAt: row.fulfilledAt, expiredAt: row.expiredAt };
  },

  /** Gives up on one open request (the bot reported it cannot be checked). Returns false when it was not open. */
  async expireOpenById(id: string): Promise<boolean> {
    const rows = await db
      .update(bookingIsellCheckRequests)
      .set({ expiredAt: sql`now()` })
      .where(and(eq(bookingIsellCheckRequests.id, id), openCond))
      .returning({ id: bookingIsellCheckRequests.id });
    return rows.length > 0;
  },

  // ── the iSell reader worker ──

  /**
   * Claims open requests for Travana's own iSell reader. Only agencies in reader mode that are connected, with a saved login and a
   * learnt trading name, an active agency, a plan with the feature, not billing-locked, and under the daily cap; only live,
   * upcoming bookings; fewer than `maxAttempts` tries and past the retry wait. An agency with a fresh claim already held (by this
   * or another server) is skipped: one worker per agency. Round robin: every agency's first request comes before any agency's
   * second. At most `perOrgMax` per agency and `totalMax` overall. Rows are locked FOR UPDATE SKIP LOCKED while they are claimed.
   */
  async claimForReader(o: ClaimReaderOptions): Promise<ClaimedReaderJob[]> {
    const staleBefore = new Date(o.now.getTime() - o.staleClaimMs);
    const other = alias(bookingIsellCheckRequests, "other_claims");
    // Every read counts toward the daily cap: the checks stored today, plus today's reads that failed (a failed read leaves
    // last_dispatched_at on its request and no check).
    const todayCounts = db
      .select({ orgId: bookingIsellChecks.orgId, checksN: sql<number>`COUNT(*)::int`.as("checks_n") })
      .from(bookingIsellChecks)
      .where(sql`((${bookingIsellChecks.receivedAt}) AT TIME ZONE 'Europe/London')::date = ${o.todayYmd}::date`)
      .groupBy(bookingIsellChecks.orgId)
      .as("reader_today_counts");
    const failedToday = db
      .select({ orgId: bookingIsellCheckRequests.orgId, failedN: sql<number>`COUNT(*)::int`.as("failed_n") })
      .from(bookingIsellCheckRequests)
      .where(and(isNull(bookingIsellCheckRequests.fulfilledAt), sql`((${bookingIsellCheckRequests.lastDispatchedAt}) AT TIME ZONE 'Europe/London')::date = ${o.todayYmd}::date`))
      .groupBy(bookingIsellCheckRequests.orgId)
      .as("reader_failed_today");
    const ranked = db
      .select({
        id: bookingIsellCheckRequests.id,
        orgId: bookingIsellCheckRequests.orgId,
        bookingId: bookingIsellCheckRequests.bookingId,
        rn: sql<number>`row_number() over (partition by ${bookingIsellCheckRequests.orgId} order by (${bookingIsellCheckRequests.reason} = 'manual') desc, ${bookingIsellCheckRequests.firstRequestedOn}, ${bookingIsellCheckRequests.createdAt}, ${bookingIsellCheckRequests.id})`.as("rn"),
        room: sql<number>`least(${o.perOrgMax}::int, ${orgIsellSettings.dailyCap} - coalesce(${todayCounts.checksN}, 0) - coalesce(${failedToday.failedN}, 0))`.as("room"),
      })
      .from(bookingIsellCheckRequests)
      .innerJoin(booking, eq(booking.id, bookingIsellCheckRequests.bookingId))
      .innerJoin(transaction, eq(transaction.id, booking.transaction_id))
      .innerJoin(organization, eq(organization.id, bookingIsellCheckRequests.orgId))
      .innerJoin(orgIsellSettings, eq(orgIsellSettings.orgId, bookingIsellCheckRequests.orgId))
      .leftJoin(todayCounts, eq(todayCounts.orgId, bookingIsellCheckRequests.orgId))
      .leftJoin(failedToday, eq(failedToday.orgId, bookingIsellCheckRequests.orgId))
      .where(
        and(
          openCond,
          eq(organization.isActive, true),
          orgReaderCond(bookingIsellCheckRequests.orgId, READER_READY_STATUSES, true),
          orgPlanAllowsIsellCond(bookingIsellCheckRequests.orgId),
          orgNotBillingLockedCond(bookingIsellCheckRequests.orgId),
          gte(booking.travel_date, o.todayYmd),
          ...liveBookingConds(),
          lt(bookingIsellCheckRequests.attempts, o.maxAttempts),
          // Retry wait: 5 minutes per attempt already made.
          or(isNull(bookingIsellCheckRequests.lastDispatchedAt), sql`${bookingIsellCheckRequests.lastDispatchedAt} <= ${o.now.toISOString()}::timestamptz - (${bookingIsellCheckRequests.attempts} * interval '5 minutes')`),
          or(isNull(bookingIsellCheckRequests.claimedAt), lt(bookingIsellCheckRequests.claimedAt, staleBefore)),
          notExists(
            db
              .select({ one: other.id })
              .from(other)
              .where(and(eq(other.orgId, bookingIsellCheckRequests.orgId), isNull(other.fulfilledAt), isNull(other.expiredAt), gte(other.claimedAt, staleBefore))),
          ),
        ),
      )
      .as("reader_ranked");
    return withDbTransaction(async () => {
      const picked = await db
        .select({ id: ranked.id, bookingId: ranked.bookingId })
        .from(ranked)
        .where(sql`${ranked.rn} <= ${ranked.room}`)
        .orderBy(asc(ranked.rn), asc(ranked.orgId), asc(ranked.id))
        .limit(o.totalMax);
      // One job per booking per pass: a second open request for the same booking is fulfilled by the same read.
      const seenBookings = new Set<string>();
      const wanted = picked.filter((p) => (seenBookings.has(p.bookingId) ? false : (seenBookings.add(p.bookingId), true)));
      if (wanted.length === 0) return [];
      const lockable = db
        .select({ id: bookingIsellCheckRequests.id })
        .from(bookingIsellCheckRequests)
        .where(and(inArray(bookingIsellCheckRequests.id, wanted.map((p) => p.id)), openCond, or(isNull(bookingIsellCheckRequests.claimedAt), lt(bookingIsellCheckRequests.claimedAt, staleBefore))))
        .for("update", { skipLocked: true });
      const claimed = await db
        .update(bookingIsellCheckRequests)
        .set({ claimedAt: o.now, claimedBy: o.claimedBy })
        .where(inArray(bookingIsellCheckRequests.id, lockable))
        .returning({ id: bookingIsellCheckRequests.id });
      if (claimed.length === 0) return [];
      const rows = await db
        .select({
          id: bookingIsellCheckRequests.id,
          orgId: bookingIsellCheckRequests.orgId,
          bookingId: bookingIsellCheckRequests.bookingId,
          haysRef: bookingIsellCheckRequests.haysRef,
          attempts: bookingIsellCheckRequests.attempts,
          reason: bookingIsellCheckRequests.reason,
          isellBookingId: booking.isell_booking_id,
        })
        .from(bookingIsellCheckRequests)
        .innerJoin(booking, eq(booking.id, bookingIsellCheckRequests.bookingId))
        .where(inArray(bookingIsellCheckRequests.id, claimed.map((c) => c.id)));
      const order = new Map(wanted.map((p, i) => [p.id, i]));
      return rows.sort((a, b) => (order.get(a.id) ?? 0) - (order.get(b.id) ?? 0));
    });
  },

  /** Gives claimed requests back untouched (no attempt counted): the worker stopped for the agency, or the run ended. */
  async releaseClaims(ids: string[], claimedBy: string): Promise<void> {
    if (ids.length === 0) return;
    await db.update(bookingIsellCheckRequests).set({ claimedAt: null, claimedBy: null }).where(and(inArray(bookingIsellCheckRequests.id, ids), eq(bookingIsellCheckRequests.claimedBy, claimedBy), openCond));
  },

  /** The request can never succeed (booking or login problem for this one booking): closed with the reader's error code. */
  async failClaimed(id: string, code: string, claimedBy: string): Promise<void> {
    await db
      .update(bookingIsellCheckRequests)
      .set({ expiredAt: sql`now()`, lastDispatchedAt: sql`now()`, lastErrorCode: code, claimedAt: null, claimedBy: null })
      .where(and(eq(bookingIsellCheckRequests.id, id), eq(bookingIsellCheckRequests.claimedBy, claimedBy), openCond));
  },

  /** A try that may work later: one more attempt counted, claim released; the third failed attempt closes the request. */
  async retryClaimed(id: string, code: string, maxAttempts: number, claimedBy: string): Promise<void> {
    await db
      .update(bookingIsellCheckRequests)
      .set({
        attempts: sql`${bookingIsellCheckRequests.attempts} + 1`,
        lastDispatchedAt: sql`now()`,
        lastErrorCode: code,
        claimedAt: null,
        claimedBy: null,
        expiredAt: sql`(CASE WHEN ${bookingIsellCheckRequests.attempts} + 1 >= ${maxAttempts} THEN now() ELSE NULL END)`,
      })
      .where(and(eq(bookingIsellCheckRequests.id, id), eq(bookingIsellCheckRequests.claimedBy, claimedBy), openCond));
  },

  /**
   * Renews this run's claim just before a read (the claim must not look stale to another server), and says whether the request is
   * still ours and still open: false = skip the job (another run took it, or an earlier read already fulfilled it).
   */
  async renewClaim(id: string, claimedBy: string, now: Date): Promise<boolean> {
    const rows = await db
      .update(bookingIsellCheckRequests)
      .set({ claimedAt: now })
      .where(and(eq(bookingIsellCheckRequests.id, id), eq(bookingIsellCheckRequests.claimedBy, claimedBy), openCond))
      .returning({ id: bookingIsellCheckRequests.id });
    return rows.length > 0;
  },

  /** Whether the agency may still be read right now: reader mode, connected, login saved, trading name learnt, active, plan, not billing-locked. */
  async isReaderReady(orgId: string): Promise<boolean> {
    const rows = await db
      .select({ one: organization.id })
      .from(organization)
      .where(and(eq(organization.id, orgId), eq(organization.isActive, true), orgReaderCond(organization.id, READER_READY_STATUSES, true), orgPlanAllowsIsellCond(organization.id), orgNotBillingLockedCond(organization.id)))
      .limit(1);
    return rows.length > 0;
  },
};
