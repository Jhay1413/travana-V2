import { beforeEach, describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { db } from "../../config/database";
import { booking, bookingBalanceState, bookingIsellCheckRequests, orgBillingAccount, orgIntegrationTokens, orgIsellSettings, organization } from "@shared/schema";
import { makeBooking, makeClient, makeOrg, makeTransaction, makeUser, truncateAll } from "../../test/factories";
import { grokRoutineRepository } from "../grok-routine/grok-routine.repository";
import { integrationTokenRepository } from "../integration-token/integration-token.repository";
import { isellCheckRequestRepository } from "./isell-check-request.repository";
import { isellCheckSelectionRepository } from "./isell-check-selection.repository";

// DB-backed (needs the disposable test database; run with `npm run test:integration`). TODAY is a fixed London day.
const TODAY = "2026-12-18";

interface Over {
  hays_ref?: string;
  travel_date?: string;
  date_created?: Date;
  booking_status?: "BOOKED" | "LOST";
  is_active?: boolean;
  is_test?: boolean;
}

let orgId: string;
let userId: string;

async function seedBooking(over: Over = {}, org = orgId, user = userId) {
  const client = await makeClient({ orgId: org });
  const deal = await makeTransaction({ user_id: user, org_id: org, client_id: client.id, status: "on_booking", is_test: over.is_test ?? false });
  return makeBooking({
    transaction_id: deal.id,
    hays_ref: over.hays_ref ?? "HAY-6765189",
    travel_date: over.travel_date ?? "2027-08-01",
    date_created: over.date_created ?? new Date("2026-12-16T10:00:00Z"),
    booking_status: over.booking_status ?? "BOOKED",
    is_active: over.is_active ?? true,
  });
}

/**
 * The agency is on Travana's own iSell reader, connected, with a saved login and a confirmed trading name: it is in the daily
 * run and its requests can be claimed. (It also keeps an own Grok token, which no longer matters for selection.)
 */
async function connectGrok(org: string): Promise<string> {
  await db
    .insert(orgIsellSettings)
    .values({ orgId: org, mode: "reader", platformStatus: "connected", usernameEnc: "v1:u", passwordEnc: "v1:p", tradingNameExpected: "Test Travel", tradingNameConfirmedAt: new Date("2026-12-01T00:00:00Z") })
    .onConflictDoNothing();
  const token = await integrationTokenRepository.insert({ orgId: org, kind: "isell_check", name: "Grok", tokenHash: randomUUID().replace(/-/g, "").padEnd(64, "0"), tokenPrefix: "ab12cd34" });
  return token.id;
}

/** The request ids the iSell reader worker would claim right now (claimed, then handed straight back so a test can ask again). */
async function claimable(now = new Date(`${TODAY}T10:00:00Z`)): Promise<string[]> {
  const jobs = await isellCheckRequestRepository.claimForReader({ now, todayYmd: TODAY, claimedBy: "test", perOrgMax: 50, totalMax: 200, maxAttempts: 3, staleClaimMs: 20 * 60_000 });
  await isellCheckRequestRepository.releaseClaims(jobs.map((j) => j.id), "test");
  return jobs.map((j) => j.id);
}

beforeEach(async () => {
  await truncateAll();
  const org = await makeOrg();
  orgId = org.id;
  await connectGrok(orgId);
  userId = (await makeUser({ orgId })).id;
});

describe("candidates: after booking window (London date of date_created)", () => {
  it("includes bookings made 2 to 9 days ago, and nothing newer or older", async () => {
    const dates = { d1: "2026-12-17T10:00:00Z", d2: "2026-12-16T10:00:00Z", d9: "2026-12-09T10:00:00Z", d10: "2026-12-08T10:00:00Z" };
    const b: Record<string, string> = {};
    for (const [k, v] of Object.entries(dates)) b[k] = (await seedBooking({ date_created: new Date(v) })).id;
    const ids = (await isellCheckSelectionRepository.listCandidates(TODAY)).map((c) => c.bookingId);
    expect(ids).toContain(b.d2);
    expect(ids).toContain(b.d9);
    expect(ids).not.toContain(b.d1);
    expect(ids).not.toContain(b.d10);
  });

  it("uses the LONDON date: a booking made at 23:30 UTC in summer is the next London day", async () => {
    // 2026-06-30 23:30Z is 1 July in London. With today = 2026-07-03 the booking date 1 July is exactly 2 days ago.
    const b = await seedBooking({ date_created: new Date("2026-06-30T23:30:00Z"), travel_date: "2027-08-01" });
    const rows = await isellCheckSelectionRepository.listCandidates("2026-07-03");
    expect(rows.find((r) => r.bookingId === b.id)?.createdOn).toBe("2026-07-01");
  });
});

describe("candidates: pre-balance window (effective due date)", () => {
  it("default due = travel date minus 14 weeks (no operator link): inside 4 weeks of it", async () => {
    // travel 2027-03-31 minus 98 days = 2026-12-23: 5 days away, inside the 28 day window.
    const near = await seedBooking({ travel_date: "2027-03-31", date_created: new Date("2026-06-01T10:00:00Z") });
    // travel 2027-08-01 minus 98 days = 2027-04-24: far away.
    const far = await seedBooking({ travel_date: "2027-08-01", date_created: new Date("2026-06-01T10:00:00Z") });
    const rows = await isellCheckSelectionRepository.listCandidates(TODAY);
    expect(rows.find((r) => r.bookingId === near.id)?.effectiveDue).toBe("2026-12-23");
    expect(rows.find((r) => r.bookingId === far.id)).toBeUndefined();
  });

  it("a moved due date (booking_balance_state) replaces the default", async () => {
    const b = await seedBooking({ travel_date: "2027-08-01", date_created: new Date("2026-06-01T10:00:00Z") });
    expect((await isellCheckSelectionRepository.listCandidates(TODAY)).find((r) => r.bookingId === b.id)).toBeUndefined();
    await db.insert(bookingBalanceState).values({ bookingId: b.id, orgId, dueDateOverride: "2027-01-10" });
    const row = (await isellCheckSelectionRepository.listCandidates(TODAY)).find((r) => r.bookingId === b.id);
    expect(row?.effectiveDue).toBe("2027-01-10");
  });

  it("a due date that has already passed is not selected", async () => {
    const b = await seedBooking({ travel_date: "2027-08-01", date_created: new Date("2026-06-01T10:00:00Z") });
    await db.insert(bookingBalanceState).values({ bookingId: b.id, orgId, dueDateOverride: "2026-12-18" });
    expect((await isellCheckSelectionRepository.listCandidates(TODAY)).find((r) => r.bookingId === b.id)).toBeUndefined();
  });
});

describe("candidates: who is excluded", () => {
  it("lost, inactive, test-deal, departed bookings and suspended agencies are never selected", async () => {
    const lost = await seedBooking({ booking_status: "LOST" });
    const inactive = await seedBooking({ is_active: false });
    const test = await seedBooking({ is_test: true });
    const departed = await seedBooking({ travel_date: "2026-12-17" });
    const ok = await seedBooking();
    const other = await makeOrg({ isActive: false });
    await connectGrok(other.id);
    const otherUser = await makeUser({ orgId: other.id });
    const suspended = await seedBooking({}, other.id, otherUser.id);
    const ids = (await isellCheckSelectionRepository.listCandidates(TODAY)).map((c) => c.bookingId);
    expect(ids).toContain(ok.id);
    for (const b of [lost, inactive, test, departed, suspended]) expect(ids).not.toContain(b.id);
  });

  it("a booking departing today is still upcoming", async () => {
    const b = await seedBooking({ travel_date: TODAY });
    expect((await isellCheckSelectionRepository.listCandidates(TODAY)).map((c) => c.bookingId)).toContain(b.id);
  });

  it("each candidate carries its own agency", async () => {
    const other = await makeOrg();
    await connectGrok(other.id);
    const otherUser = await makeUser({ orgId: other.id });
    const a = await seedBooking();
    const b = await seedBooking({}, other.id, otherUser.id);
    const rows = await isellCheckSelectionRepository.listCandidates(TODAY);
    expect(rows.find((r) => r.bookingId === a.id)?.orgId).toBe(orgId);
    expect(rows.find((r) => r.bookingId === b.id)?.orgId).toBe(other.id);
  });
});

describe("request lifecycle", () => {
  async function seedRequest(bookingId: string, over: Partial<typeof bookingIsellCheckRequests.$inferInsert> = {}) {
    return isellCheckRequestRepository.insertIfAbsent({
      orgId,
      bookingId,
      haysRef: "HAY-6765189",
      reason: "after_booking",
      targetDate: "2026-12-16",
      firstRequestedOn: TODAY,
      ...over,
    });
  }

  it("insertIfAbsent is idempotent per (booking, reason, target date); a moved due date is a new row", async () => {
    const b = await seedBooking();
    expect(await seedRequest(b.id, { reason: "pre_balance", targetDate: "2027-01-10" })).not.toBeNull();
    expect(await seedRequest(b.id, { reason: "pre_balance", targetDate: "2027-01-10" })).toBeNull();
    expect(await seedRequest(b.id, { reason: "pre_balance", targetDate: "2027-01-17" })).not.toBeNull();
  });

  it("the reader claims open requests with attempts left on live bookings; not exhausted, lost or fulfilled ones", async () => {
    const fresh = await seedBooking();
    const triedYesterday = await seedBooking();
    const exhausted = await seedBooking();
    const lost = await seedBooking({ booking_status: "LOST" });
    const reqFresh = await seedRequest(fresh.id);
    const reqYesterday = await seedRequest(triedYesterday.id);
    const reqExhausted = await seedRequest(exhausted.id);
    const reqLost = await seedRequest(lost.id);
    await db.update(bookingIsellCheckRequests).set({ attempts: 1, lastDispatchedAt: new Date("2026-12-17T07:00:00Z") }).where(eq(bookingIsellCheckRequests.id, reqYesterday!.id));
    await db.update(bookingIsellCheckRequests).set({ attempts: 3, lastDispatchedAt: new Date("2026-12-17T07:00:00Z") }).where(eq(bookingIsellCheckRequests.id, reqExhausted!.id));
    // One worker per agency: each pass hands out one request of this agency, so collect them pass by pass.
    const seen = new Set<string>();
    for (let i = 0; i < 4; i += 1) {
      const jobs = await isellCheckRequestRepository.claimForReader({ now: new Date(`${TODAY}T10:00:00Z`), todayYmd: TODAY, claimedBy: `w${i}`, perOrgMax: 50, totalMax: 200, maxAttempts: 3, staleClaimMs: 20 * 60_000 });
      for (const j of jobs) {
        seen.add(j.id);
        await isellCheckRequestRepository.failClaimed(j.id, "not_found", `w${i}`);
      }
    }
    expect([...seen].sort()).toEqual([reqFresh!.id, reqYesterday!.id].sort());
    expect(seen.has(reqExhausted!.id)).toBe(false);
    expect(seen.has(reqLost!.id)).toBe(false);
  });

  it("markDispatched adds an attempt and records the status; expireExhausted gives up 3-attempt requests asked on an earlier day", async () => {
    const b = await seedBooking();
    const r = await seedRequest(b.id);
    await isellCheckRequestRepository.markDispatched([r!.id], "failed");
    let [row] = await db.select().from(bookingIsellCheckRequests).where(eq(bookingIsellCheckRequests.id, r!.id));
    expect(row).toMatchObject({ attempts: 1, dispatchStatus: "failed" });
    expect(row.lastDispatchedAt).not.toBeNull();

    await db.update(bookingIsellCheckRequests).set({ attempts: 3, lastDispatchedAt: new Date("2026-12-18T07:00:00Z") }).where(eq(bookingIsellCheckRequests.id, r!.id));
    expect(await isellCheckRequestRepository.expireExhausted(TODAY, 3)).toBe(0); // the third ask was today: a full day to answer first
    expect(await isellCheckRequestRepository.expireExhausted("2026-12-19", 3)).toBe(1);
    [row] = await db.select().from(bookingIsellCheckRequests).where(eq(bookingIsellCheckRequests.id, r!.id));
    expect(row.expiredAt).not.toBeNull();
    expect(await isellCheckRequestRepository.expireExhausted("2026-12-19", 3)).toBe(0);
  });

  it("countsForOrg counts pending and recent no-reply for the agency only", async () => {
    const b1 = await seedBooking();
    const b2 = await seedBooking();
    await seedRequest(b1.id);
    const r2 = await seedRequest(b2.id);
    await db.update(bookingIsellCheckRequests).set({ expiredAt: new Date() }).where(eq(bookingIsellCheckRequests.id, r2!.id));
    expect(await isellCheckRequestRepository.countsForOrg(orgId, TODAY)).toEqual({ pending: 1, noReply: 1 });
    const other = await makeOrg();
    expect(await isellCheckRequestRepository.countsForOrg(other.id, TODAY)).toEqual({ pending: 0, noReply: 0 });
  });

  it("organization.is_active=false hides an agency's requests from the dispatcher", async () => {
    const b = await seedBooking();
    await seedRequest(b.id);
    await db.update(organization).set({ isActive: false }).where(eq(organization.id, orgId));
    expect(await claimable()).toEqual([]);
  });

  it("a manual request is one row per booking per day: pressed again it is reopened (attempts 0, not expired, not fulfilled), never duplicated", async () => {
    const b = await seedBooking();
    const first = await isellCheckRequestRepository.upsertManual({ orgId, bookingId: b.id, haysRef: "HAY-6765189", todayYmd: TODAY, now: new Date() });
    expect(first).toMatchObject({ reason: "manual", targetDate: TODAY, firstRequestedOn: TODAY, attempts: 0 });
    await isellCheckRequestRepository.markDispatched([first.id], "sent");
    await db.update(bookingIsellCheckRequests).set({ attempts: 3, expiredAt: new Date(), createdAt: new Date("2000-01-01T09:00:00Z") }).where(eq(bookingIsellCheckRequests.id, first.id));

    const again = await isellCheckRequestRepository.upsertManual({ orgId, bookingId: b.id, haysRef: "HAY-6765189", todayYmd: TODAY, now: new Date() });
    expect(again.id).toBe(first.id);
    expect(again).toMatchObject({ attempts: 0, expiredAt: null, fulfilledAt: null, lastDispatchedAt: null, dispatchStatus: "not_configured" });
    expect(again.createdAt.getTime()).toBeGreaterThan(new Date("2000-01-01T09:00:00Z").getTime());
    expect(await db.select().from(bookingIsellCheckRequests).where(eq(bookingIsellCheckRequests.bookingId, b.id))).toHaveLength(1);

    // A different London day is a new row.
    const tomorrow = await isellCheckRequestRepository.upsertManual({ orgId, bookingId: b.id, haysRef: "HAY-6765189", todayYmd: "2026-12-19", now: new Date() });
    expect(tomorrow.id).not.toBe(first.id);
  });

  it("the 10-minute limit reads the newest manual request time from the table (daily requests do not count)", async () => {
    const b = await seedBooking();
    expect(await isellCheckRequestRepository.latestManualRequestAt(b.id)).toBeNull();
    await seedRequest(b.id); // after_booking
    expect(await isellCheckRequestRepository.latestManualRequestAt(b.id)).toBeNull();
    const m = await isellCheckRequestRepository.upsertManual({ orgId, bookingId: b.id, haysRef: "HAY-6765189", todayYmd: TODAY, now: new Date() });
    const at = await isellCheckRequestRepository.latestManualRequestAt(b.id);
    expect(at?.getTime()).toBe(m.createdAt.getTime());
  });

  it("a manual request is dispatched and expires like the others (open, under 3 attempts, listed for Grok)", async () => {
    const b = await seedBooking();
    const m = await isellCheckRequestRepository.upsertManual({ orgId, bookingId: b.id, haysRef: "HAY-6765189", todayYmd: TODAY, now: new Date() });
    expect((await claimable())).toContain(m.id);
    expect((await isellCheckRequestRepository.listOpenForOrg(orgId, TODAY)).find((r) => r.id === m.id)?.reason).toBe("manual");
  });

  it("isGrokSetUp: true with an unrevoked token, false without", async () => {
    expect(await isellCheckRequestRepository.isGrokSetUp(orgId)).toBe(true);
    await db.update(orgIntegrationTokens).set({ revokedAt: new Date() }).where(eq(orgIntegrationTokens.orgId, orgId));
    expect(await isellCheckRequestRepository.isGrokSetUp(orgId)).toBe(false);
  });

  it("a booking that becomes LOST after being requested: its request is closed, and it stops counting and listing", async () => {
    const stays = await seedBooking();
    const goes = await seedBooking();
    await seedRequest(stays.id);
    const lostReq = await seedRequest(goes.id);
    await db.update(booking).set({ booking_status: "LOST" }).where(eq(booking.id, goes.id));

    // Not dispatched, not listed for Grok, not counted - even before the daily run closes it.
    expect((await claimable())).not.toContain(lostReq!.id);
    expect((await isellCheckRequestRepository.listOpenForOrg(orgId, TODAY)).map((r) => r.id)).not.toContain(lostReq!.id);
    expect(await isellCheckRequestRepository.countsForOrg(orgId, TODAY)).toEqual({ pending: 1, noReply: 0 });

    expect(await isellCheckRequestRepository.expireNonLive(TODAY)).toBe(1);
    const [row] = await db.select().from(bookingIsellCheckRequests).where(eq(bookingIsellCheckRequests.id, lostReq!.id));
    expect(row.expiredAt).not.toBeNull();
    expect(await isellCheckRequestRepository.expireNonLive(TODAY)).toBe(0);
  });

  it("a departed booking's open request is closed and never listed for Grok", async () => {
    const b = await seedBooking({ travel_date: TODAY });
    const req = await seedRequest(b.id);
    expect((await isellCheckRequestRepository.listOpenForOrg(orgId, TODAY)).map((r) => r.id)).toContain(req!.id);
    expect((await isellCheckRequestRepository.listOpenForOrg(orgId, "2026-12-19")).map((r) => r.id)).not.toContain(req!.id);
    expect(await isellCheckRequestRepository.expireNonLive("2026-12-19")).toBe(1);
  });
});

describe("only agencies that use Grok, and none that billing has locked", () => {
  it("an agency with no token and no enabled routine gets no candidates and no dispatch", async () => {
    const quiet = await makeOrg();
    const quietUser = await makeUser({ orgId: quiet.id });
    const b = await seedBooking({}, quiet.id, quietUser.id);
    expect((await isellCheckSelectionRepository.listCandidates(TODAY)).map((c) => c.bookingId)).not.toContain(b.id);
    const req = await isellCheckRequestRepository.insertIfAbsent({ orgId: quiet.id, bookingId: b.id, haysRef: "HAY-6765189", reason: "after_booking", targetDate: "2026-12-16", firstRequestedOn: TODAY });
    expect((await claimable())).not.toContain(req!.id);
  });

  it("only agencies on Travana's own reader are selected: a Grok token or routine alone no longer counts", async () => {
    const other = await makeOrg();
    const otherUser = await makeUser({ orgId: other.id });
    await integrationTokenRepository.insert({ orgId: other.id, kind: "isell_check", name: "Grok", tokenHash: randomUUID().replace(/-/g, "").padEnd(64, "0"), tokenPrefix: "cd34ab12" });
    await grokRoutineRepository.upsert(other.id, { webhookUrl: null, encryptedSecret: null, enabled: true });
    await db.insert(orgIsellSettings).values({ orgId: other.id, mode: "byo_grok", platformStatus: "connected" });
    const b = await seedBooking({}, other.id, otherUser.id);
    expect((await isellCheckSelectionRepository.listCandidates(TODAY)).map((c) => c.bookingId)).not.toContain(b.id);
    // Once its iSell login passes Test login it is a reader agency, and in the run.
    await db.update(orgIsellSettings).set({ mode: "reader" }).where(eq(orgIsellSettings.orgId, other.id));
    expect((await isellCheckSelectionRepository.listCandidates(TODAY)).map((c) => c.bookingId)).toContain(b.id);
  });

  it("a billing-locked Stripe agency is skipped (selection and dispatch) and picked up again after unlock; a manual-mode one is never skipped", async () => {
    const b = await seedBooking();
    const req = await isellCheckRequestRepository.insertIfAbsent({ orgId, bookingId: b.id, haysRef: "HAY-6765189", reason: "after_booking", targetDate: "2026-12-16", firstRequestedOn: TODAY });
    const ids = async () => (await isellCheckSelectionRepository.listCandidates(TODAY)).map((c) => c.bookingId);
    const dispatchable = () => claimable();
    expect(await ids()).toContain(b.id);
    expect(await dispatchable()).toContain(req!.id);

    await db.insert(orgBillingAccount).values({ orgId, billingMode: "stripe", status: "unpaid", lockedAt: new Date() });
    expect(await ids()).not.toContain(b.id);
    expect(await dispatchable()).not.toContain(req!.id);
    // Nothing was expired because of the lock.
    const [row] = await db.select().from(bookingIsellCheckRequests).where(eq(bookingIsellCheckRequests.id, req!.id));
    expect(row.expiredAt).toBeNull();

    await db.update(orgBillingAccount).set({ lockedAt: null }).where(eq(orgBillingAccount.orgId, orgId));
    expect(await ids()).toContain(b.id);
    expect(await dispatchable()).toContain(req!.id);

    // A manual-mode agency with a stale lock mark is never locked.
    await db.update(orgBillingAccount).set({ billingMode: "manual", lockedAt: new Date() }).where(eq(orgBillingAccount.orgId, orgId));
    expect(await ids()).toContain(b.id);
  });
});
