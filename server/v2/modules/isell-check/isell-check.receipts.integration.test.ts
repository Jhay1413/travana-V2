import { beforeEach, describe, expect, it } from "vitest";
import { and, eq, isNull } from "drizzle-orm";
import { db } from "../../config/database";
import { bookingIsellCheckRequests, bookingPayments, booking as bookingTable } from "@shared/schema";
import type { IsellBookingRead } from "@shared/isell-check/isell-reader.contract";
import { makeBooking, makeClient, makeOrg, makeTransaction, makeUser, truncateAll } from "../../test/factories";
import { balancesRepository } from "../balances/balances.repository";
import { isellSettingsRepository } from "../isell-settings/isell-settings.repository";
import { isellCheckRepository } from "./isell-check.repository";
import { isellCheckRequestRepository } from "./isell-check-request.repository";
import { isellCheckService } from "./isell-check.service";

// DB-backed (needs the disposable test database; run with `npm run test:integration`).
// iSell receipts become one payment each, once, under the booking's money lock.

let orgId: string;
let userId: string;
let bookingId: string;
const TODAY = "2026-12-21";

const receipt = (id: string, date: string, totalPence: number, method = "Visa Debit") => ({ id, date, method, totalPence, cardFeePence: 0, unapportionedPence: 0 });
const read = (receipts = [receipt("17382569", "2026-07-13", 18000), receipt("17645193", "2026-08-20", 20670, "Direct Debit Subscription")]): IsellBookingRead => ({
  haysRef: "HAY-6435106",
  isellBookingId: "90666205",
  bookedOn: "2026-07-13",
  departureDate: "2027-08-25",
  bookingStatus: "Changed",
  dueDate: "2027-07-14",
  balanceDuePence: 144711,
  tradingName: "Tinas Travel Deals",
  receipts,
  refunds: [],
});
let clock = Date.parse("2026-12-21T10:00:00Z");
const tick = (): Date => new Date((clock += 60_000));

const allPayments = () => db.select().from(bookingPayments).where(eq(bookingPayments.bookingId, bookingId));
const live = async () => (await allPayments()).filter((p) => p.deletedAt === null);
const pence = (rows: { amount: string }[]): number => rows.reduce((s, r) => s + Math.round(Number(r.amount) * 100), 0);

beforeEach(async () => {
  await truncateAll();
  const org = await makeOrg();
  orgId = org.id;
  userId = (await makeUser({ orgId })).id;
  const client = await makeClient({ orgId });
  const deal = await makeTransaction({ user_id: userId, org_id: orgId, client_id: client.id, status: "on_booking", is_test: false });
  const b = await makeBooking({ transaction_id: deal.id, hays_ref: "HAY-6435106", travel_date: "2027-08-25", booking_status: "BOOKED", is_active: true });
  bookingId = b.id;
});

describe("receipts become payments once", () => {
  it("writes one iSell payment per receipt, linked to the check and the receipt, and caches the iSell booking id", async () => {
    const out = await isellCheckService.submitFromReader(orgId, null, read(), tick());
    expect(out).toMatchObject({ kind: "stored", created: 2 });
    const rows = await live();
    expect(rows.map((r) => r.isellReceiptId).sort()).toEqual(["17382569", "17645193"]);
    expect(rows.every((r) => r.source === "isell" && r.createdByName === "iSell" && r.createdBy === null && r.isellCheckId !== null)).toBe(true);
    expect(pence(rows)).toBe(38670);
    const [b] = await db.select({ id: bookingTable.isell_booking_id }).from(bookingTable).where(eq(bookingTable.id, bookingId));
    expect(b.id).toBe("90666205");
    expect(await isellCheckRepository.latestForBooking(orgId, bookingId)).toMatchObject({ source: "reader", scope: "receipts", isellBookingId: "90666205" });
  });

  it("a rerun adds nothing (idempotent) but stores the newer check", async () => {
    await isellCheckService.submitFromReader(orgId, null, read(), tick());
    const second = await isellCheckService.submitFromReader(orgId, null, read(), tick());
    expect(second).toMatchObject({ kind: "stored", created: 0, linked: 0, replaced: 0 });
    expect(await live()).toHaveLength(2);
  });

  it("the unique index: the same receipt id cannot be stored twice for an agency, even when the first was deleted", async () => {
    await isellCheckService.submitFromReader(orgId, null, read(), tick());
    const dup = await balancesRepository.insertReceiptPayment({ orgId, bookingId, amountPence: 18000, method: "card", paidAt: "2026-07-13", note: null, userId: null, userName: "iSell", source: "isell", isellReceiptId: "17382569" });
    expect(dup).toBeNull();
    // Staff delete it: still never added back.
    await db.update(bookingPayments).set({ deletedAt: new Date(), deletedBy: userId }).where(and(eq(bookingPayments.bookingId, bookingId), eq(bookingPayments.isellReceiptId, "17382569")));
    const out = await isellCheckService.submitFromReader(orgId, null, read(), tick());
    expect(out).toMatchObject({ kind: "stored", created: 0 });
    expect(await live()).toHaveLength(1);
    expect(await allPayments()).toHaveLength(2);
    expect((await isellCheckRepository.latestForBooking(orgId, bookingId))?.serverFlags).toContain("isell_receipt_removed_in_travana");
  });

  it("two checks racing for one booking record each receipt once", async () => {
    const results = await Promise.all([isellCheckService.submitFromReader(orgId, null, read(), tick()), isellCheckService.submitFromReader(orgId, null, read(), tick())]);
    expect(results.map((r) => r.kind).sort()).toEqual(["stored", "stored"]);
    expect(await live()).toHaveLength(2);
    expect(pence(await live())).toBe(38670);
  });

  it("links a matching staff payment instead of adding a row, keeping its source, method and date", async () => {
    await balancesRepository.insertPayment({ orgId, bookingId, amountPence: 18000, method: "cash", paidAt: "2026-07-15", note: null, userId, userName: "Sam" });
    await isellCheckService.submitFromReader(orgId, null, read(), tick());
    const rows = await live();
    expect(rows).toHaveLength(2);
    const linked = rows.find((r) => r.isellReceiptId === "17382569");
    expect(linked).toMatchObject({ source: "staff", method: "cash", paidAt: "2026-07-15", createdByName: "Sam" });
  });

  it("never lets Travana's recorded total go above iSell's paid total", async () => {
    await balancesRepository.insertPayment({ orgId, bookingId, amountPence: 10000, method: "cash", paidAt: "2026-01-01", note: null, userId, userName: "Sam" });
    await isellCheckService.submitFromReader(orgId, null, read([receipt("1", "2026-07-13", 18000)]), tick());
    expect(pence(await live())).toBe(10000);
    expect((await isellCheckRepository.latestForBooking(orgId, bookingId))?.serverFlags).toContain("receipt_would_double_count");
  });
});

describe("lump replacement", () => {
  it("soft-deletes the old 'From iSell' top-up with the reason and records the receipts, in one go", async () => {
    await balancesRepository.insertPayment({ orgId, bookingId, amountPence: 38670, method: "card", paidAt: "2026-11-20", note: "From iSell check 20 Nov 2026", userId: null, userName: "iSell", source: "isell" });
    const out = await isellCheckService.submitFromReader(orgId, null, read(), tick());
    expect(out).toMatchObject({ kind: "stored", created: 2, replaced: 1 });
    const all = await allPayments();
    const lump = all.find((p) => p.isellReceiptId === null);
    expect(lump?.deletedAt).not.toBeNull();
    expect(lump?.note).toBe("Replaced by iSell receipts on 21 Dec 2026");
    expect(pence(await live())).toBe(38670);
    // A second run changes nothing.
    expect(await isellCheckService.submitFromReader(orgId, null, read(), tick())).toMatchObject({ created: 0, replaced: 0 });
  });

  it("leaves the lump alone when the receipts page shows no money", async () => {
    await balancesRepository.insertPayment({ orgId, bookingId, amountPence: 38670, method: "card", paidAt: "2026-11-20", note: null, userId: null, userName: "iSell", source: "isell" });
    await isellCheckService.submitFromReader(orgId, null, read([]), tick());
    expect(pence(await live())).toBe(38670);
  });

  it("the backfill queues a reader request only for lump bookings of reader agencies, and a rerun queues the same single request", async () => {
    await balancesRepository.insertPayment({ orgId, bookingId, amountPence: 38670, method: "card", paidAt: "2026-11-20", note: null, userId: null, userName: "iSell", source: "isell" });
    await isellSettingsRepository.upsert(orgId, { mode: "reader", platformStatus: "connected" });
    expect(await isellCheckService.enqueueReceiptBackfill(new Date("2026-12-21T10:00:00Z"))).toEqual({ withLumps: 1, queued: 1, skippedNotReader: 0, skippedNotLive: 0, skippedNoRef: 0 });
    expect(await isellCheckService.enqueueReceiptBackfill(new Date("2026-12-21T10:05:00Z"))).toMatchObject({ queued: 1 });
    const rows = await db.select().from(bookingIsellCheckRequests).where(eq(bookingIsellCheckRequests.orgId, orgId));
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ reason: "manual", dispatchStatus: "reader" });
  });
});

describe("claimForReader", () => {
  const options = (over: Record<string, unknown> = {}) => ({ now: new Date(`${TODAY}T10:00:00Z`), todayYmd: TODAY, claimedBy: "w1", perOrgMax: 50, totalMax: 200, maxAttempts: 3, staleClaimMs: 20 * 60_000, ...over });
  async function readerAgency(over: { status?: "connected" | "paused" | "awaiting_confirm"; named?: boolean; login?: boolean; cap?: number } = {}) {
    await isellSettingsRepository.upsert(orgId, {
      mode: "reader",
      platformStatus: over.status ?? "connected",
      usernameEnc: over.login === false ? null : "v1:u",
      passwordEnc: over.login === false ? null : "v1:p",
      // The name a passing Test login learnt (it confirms itself; there is no Super Admin approval step).
      tradingNameExpected: over.named === false ? null : "Tinas Travel Deals",
      tradingNameConfirmedAt: over.named === false ? null : new Date("2026-12-01T00:00:00Z"),
      ...(over.cap ? { dailyCap: over.cap } : {}),
    });
  }
  const request = () => isellCheckRequestRepository.insertIfAbsent({ orgId, bookingId, haysRef: "HAY-6435106", reason: "after_booking", targetDate: "2026-12-19", firstRequestedOn: TODAY, dispatchStatus: "reader" });

  it("claims an open request of a ready reader agency, marks it claimed and never hands it out twice", async () => {
    await readerAgency();
    const r = await request();
    const first = await isellCheckRequestRepository.claimForReader(options());
    expect(first.map((j) => j.id)).toEqual([r!.id]);
    expect(first[0]).toMatchObject({ orgId, bookingId, haysRef: "HAY-6435106", isellBookingId: null });
    expect(await isellCheckRequestRepository.claimForReader(options({ claimedBy: "w2" }))).toEqual([]);
    // A crashed run's claim is taken over once it is stale.
    const later = await isellCheckRequestRepository.claimForReader(options({ now: new Date(`${TODAY}T10:30:00Z`), claimedBy: "w2" }));
    expect(later).toHaveLength(1);
  });

  it("a legacy awaiting_confirm agency with a learnt trading name is claimed (no approval step exists any more)", async () => {
    await readerAgency({ status: "awaiting_confirm" });
    const r = await request();
    expect((await isellCheckRequestRepository.claimForReader(options())).map((j) => j.id)).toEqual([r!.id]);
    expect(await isellCheckRequestRepository.isReaderReady(orgId)).toBe(true);
  });

  it("skips agencies that are not ready: paused, no login, no trading name learnt", async () => {
    await request();
    for (const over of [{ status: "paused" as const }, { login: false }, { named: false }]) {
      await readerAgency(over);
      expect(await isellCheckRequestRepository.claimForReader(options())).toEqual([]);
    }
  });

  it("an agency not on the reader is never claimed (Grok-run agencies pause)", async () => {
    await isellSettingsRepository.upsert(orgId, { mode: "platform", platformStatus: "connected" });
    await request();
    expect(await isellCheckRequestRepository.claimForReader(options())).toEqual([]);
  });

  it("respects the retry wait and the 3 attempts", async () => {
    await readerAgency();
    const r = await request();
    await isellCheckRequestRepository.claimForReader(options());
    await isellCheckRequestRepository.retryClaimed(r!.id, "network", 3, "w1");
    expect(await isellCheckRequestRepository.claimForReader(options({ now: new Date() }))).toEqual([]);
    const [row] = await db.select().from(bookingIsellCheckRequests).where(eq(bookingIsellCheckRequests.id, r!.id));
    expect(row).toMatchObject({ attempts: 1, lastErrorCode: "network", claimedAt: null, expiredAt: null });
    // Each later try is a fresh claim by the same worker.
    for (let i = 0; i < 2; i += 1) {
      await db.update(bookingIsellCheckRequests).set({ claimedBy: "w1", claimedAt: new Date() }).where(eq(bookingIsellCheckRequests.id, r!.id));
      await isellCheckRequestRepository.retryClaimed(r!.id, "network", 3, "w1");
    }
    const [done] = await db.select().from(bookingIsellCheckRequests).where(and(eq(bookingIsellCheckRequests.id, r!.id)));
    expect(done.attempts).toBe(3);
    expect(done.expiredAt).not.toBeNull();
  });

  it("release gives a claim back untouched; fail closes the request with the error code", async () => {
    await readerAgency();
    const r = await request();
    const [job] = await isellCheckRequestRepository.claimForReader(options());
    await isellCheckRequestRepository.releaseClaims([job.id], "w1");
    expect(await isellCheckRequestRepository.claimForReader(options())).toHaveLength(1);
    await db.update(bookingIsellCheckRequests).set({ claimedBy: "w1", claimedAt: new Date() }).where(eq(bookingIsellCheckRequests.id, r!.id));
    await isellCheckRequestRepository.failClaimed(r!.id, "not_found", "w1");
    const open = await db.select().from(bookingIsellCheckRequests).where(and(eq(bookingIsellCheckRequests.id, r!.id), isNull(bookingIsellCheckRequests.expiredAt)));
    expect(open).toEqual([]);
  });

  it("stops at the daily cap", async () => {
    await readerAgency({ cap: 1 });
    await request();
    await isellCheckService.submitFromReader(orgId, null, read(), new Date(`${TODAY}T08:00:00Z`));
    // One check received today already: the cap of 1 leaves no room.
    await db.update(bookingIsellCheckRequests).set({ fulfilledAt: null, fulfilledCheckId: null }).where(eq(bookingIsellCheckRequests.orgId, orgId));
    expect(await isellCheckRequestRepository.claimForReader(options({ now: new Date(), todayYmd: new Date().toISOString().slice(0, 10) }))).toEqual([]);
  });
});

describe("claim safety (renewal, ownership, duplicates, cap, fulfilment)", () => {
  const options = (over: Record<string, unknown> = {}) => ({ now: new Date(`${TODAY}T10:00:00Z`), todayYmd: TODAY, claimedBy: "w1", perOrgMax: 50, totalMax: 200, maxAttempts: 3, staleClaimMs: 20 * 60_000, ...over });
  const ready = () =>
    isellSettingsRepository.upsert(orgId, { mode: "reader", platformStatus: "connected", usernameEnc: "v1:u", passwordEnc: "v1:p", tradingNameExpected: "Tinas Travel Deals", tradingNameConfirmedAt: new Date("2026-12-01T00:00:00Z") });
  const open = (reason: "after_booking" | "pre_balance", targetDate: string) =>
    isellCheckRequestRepository.insertIfAbsent({ orgId, bookingId, haysRef: "HAY-6435106", reason, targetDate, firstRequestedOn: TODAY, dispatchStatus: "reader" });

  it("one job per booking per pass: two open requests for one booking give one job, and one read fulfils both", async () => {
    await ready();
    const a = await open("after_booking", "2026-12-19");
    const b = await open("pre_balance", "2027-01-05");
    const jobs = await isellCheckRequestRepository.claimForReader(options());
    expect(jobs).toHaveLength(1);
    await isellCheckService.submitFromReader(orgId, jobs[0].id, read(), new Date(`${TODAY}T10:00:01Z`));
    const rows = await db.select().from(bookingIsellCheckRequests).where(eq(bookingIsellCheckRequests.orgId, orgId));
    expect(rows.every((r) => r.fulfilledAt !== null && r.claimedAt === null && r.claimedBy === null)).toBe(true);
    expect([a!.id, b!.id].sort()).toEqual(rows.map((r) => r.id).sort());
  });

  it("renewClaim works only for the owner of an open claim; another worker cannot release, fail or retry it", async () => {
    await ready();
    const r = await open("after_booking", "2026-12-19");
    await isellCheckRequestRepository.claimForReader(options());
    expect(await isellCheckRequestRepository.renewClaim(r!.id, "w2", new Date())).toBe(false);
    expect(await isellCheckRequestRepository.renewClaim(r!.id, "w1", new Date(`${TODAY}T10:10:00Z`))).toBe(true);
    await isellCheckRequestRepository.releaseClaims([r!.id], "w2");
    await isellCheckRequestRepository.failClaimed(r!.id, "not_found", "w2");
    await isellCheckRequestRepository.retryClaimed(r!.id, "network", 3, "w2");
    const [row] = await db.select().from(bookingIsellCheckRequests).where(eq(bookingIsellCheckRequests.id, r!.id));
    expect(row).toMatchObject({ claimedBy: "w1", attempts: 0, expiredAt: null });
    expect(row.claimedAt?.toISOString()).toBe(`${TODAY}T10:10:00.000Z`);
    // A request that was answered meanwhile is no longer renewable.
    await isellCheckService.submitFromReader(orgId, r!.id, read(), new Date(`${TODAY}T10:11:00Z`));
    expect(await isellCheckRequestRepository.renewClaim(r!.id, "w1", new Date())).toBe(false);
  });

  it("pressing Check iSell now again drops an old claim", async () => {
    await ready();
    const r = await open("after_booking", "2026-12-19");
    await isellCheckRequestRepository.claimForReader(options());
    const m = await isellCheckRequestRepository.upsertManual({ orgId, bookingId, haysRef: "HAY-6435106", todayYmd: TODAY, now: new Date(`${TODAY}T10:01:00Z`), dispatchStatus: "reader" });
    await isellCheckRequestRepository.upsertManual({ orgId, bookingId, haysRef: "HAY-6435106", todayYmd: TODAY, now: new Date(`${TODAY}T10:02:00Z`), dispatchStatus: "reader" });
    await db.update(bookingIsellCheckRequests).set({ claimedBy: "w1", claimedAt: new Date() }).where(eq(bookingIsellCheckRequests.id, m.id));
    await isellCheckRequestRepository.upsertManual({ orgId, bookingId, haysRef: "HAY-6435106", todayYmd: TODAY, now: new Date(`${TODAY}T10:03:00Z`), dispatchStatus: "reader" });
    const [row] = await db.select().from(bookingIsellCheckRequests).where(eq(bookingIsellCheckRequests.id, m.id));
    expect(row).toMatchObject({ claimedAt: null, claimedBy: null });
    expect(r).not.toBeNull();
  });

  it("failed reads count toward the daily cap", async () => {
    await isellSettingsRepository.upsert(orgId, { mode: "reader", platformStatus: "connected", usernameEnc: "v1:u", passwordEnc: "v1:p", tradingNameExpected: "Tinas Travel Deals", dailyCap: 1 });
    const r = await open("after_booking", "2026-12-19");
    await isellCheckRequestRepository.claimForReader(options());
    await isellCheckRequestRepository.retryClaimed(r!.id, "network", 3, "w1");
    // One failed read today used the cap of 1 (the retry wait is also over by then).
    expect(await isellCheckRequestRepository.claimForReader(options({ now: new Date(`${TODAY}T11:00:00Z`) }))).toEqual([]);
  });

  it("isReaderReady follows pause and the saved login", async () => {
    await ready();
    expect(await isellCheckRequestRepository.isReaderReady(orgId)).toBe(true);
    await isellSettingsRepository.upsert(orgId, { platformStatus: "paused" });
    expect(await isellCheckRequestRepository.isReaderReady(orgId)).toBe(false);
  });
});

describe("receipts: owner decisions on edited lumps, future receipts and the due date", () => {
  it("a lump staff edited is kept and flagged", async () => {
    const id = await balancesRepository.insertPayment({ orgId, bookingId, amountPence: 38670, method: "card", paidAt: "2026-11-20", note: null, userId: null, userName: "iSell", source: "isell" });
    await balancesRepository.updatePayment(orgId, bookingId, id, { note: "checked with customer" }, userId);
    const out = await isellCheckService.submitFromReader(orgId, null, read(), tick());
    expect(out).toMatchObject({ kind: "stored", replaced: 0, created: 0 });
    expect(pence(await live())).toBe(38670);
    expect((await isellCheckRepository.latestForBooking(orgId, bookingId))?.serverFlags).toContain("isell_lump_edited_kept");
  });

  it("a receipt dated in the future is not recorded", async () => {
    await isellCheckService.submitFromReader(orgId, null, read([receipt("1", "2027-02-01", 5000)]), tick());
    expect(await live()).toHaveLength(0);
    expect((await isellCheckRepository.latestForBooking(orgId, bookingId))?.serverFlags).toContain("isell_receipt_future");
  });

  it("a booking with no iSell due date stores null and the flag", async () => {
    await isellCheckService.submitFromReader(orgId, null, { ...read(), dueDate: null }, tick());
    const latest = await isellCheckRepository.latestForBooking(orgId, bookingId);
    expect(latest?.paymentDueDate).toBeNull();
    expect(latest?.serverFlags).toContain("isell_due_date_missing");
  });

  it("the backfill leaves departed bookings alone", async () => {
    await balancesRepository.insertPayment({ orgId, bookingId, amountPence: 38670, method: "card", paidAt: "2026-11-20", note: null, userId: null, userName: "iSell", source: "isell" });
    await isellSettingsRepository.upsert(orgId, { mode: "reader", platformStatus: "connected" });
    await db.update(bookingTable).set({ travel_date: "2026-12-01" }).where(eq(bookingTable.id, bookingId));
    expect(await isellCheckService.enqueueReceiptBackfill(new Date("2026-12-21T10:00:00Z"))).toMatchObject({ withLumps: 0, queued: 0 });
  });
});
