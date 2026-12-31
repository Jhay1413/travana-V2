import { beforeEach, describe, expect, it } from "vitest";
import { and, eq } from "drizzle-orm";
import { db } from "../../config/database";
import { bookingIsellCheckRequests, bookingIsellChecks } from "@shared/schema";
import { makeBooking, makeBranch, makeClient, makeOrg, makeTransaction, makeUser, truncateAll } from "../../test/factories";
import { balancesRepository } from "../balances/balances.repository";
import { isellCheckRequestRepository } from "./isell-check-request.repository";

// DB-backed (needs the disposable test database; run with `npm run test:integration`).
// "Check unpaid in iSell": the owing read (Balances rule, no filters), checked-today, the 10-minute window and the batch upsert.

const TODAY = "2026-12-23";
const NOW = new Date("2026-12-23T12:00:00Z");

let orgId: string;
let otherOrgId: string;
let userId: string;
let shopA: { id: string };
let shopB: { id: string };

async function deal(o: { orgId?: string; branchId?: string; sales?: string; hays?: string; status?: string; travel?: string } = {}) {
  const org = o.orgId ?? orgId;
  const client = await makeClient({ orgId: org });
  const txn = await makeTransaction({ user_id: userId, org_id: org, branch_id: o.branchId ?? shopA.id, client_id: client.id, status: "on_booking", is_test: false });
  return makeBooking({
    transaction_id: txn.id,
    hays_ref: o.hays ?? "HAY-6000001",
    travel_date: o.travel ?? "2027-03-01",
    booking_status: o.status ?? "BOOKED",
    is_active: true,
    date_created: new Date("2026-11-01T10:00:00Z"),
    sales_price: o.sales ?? "1000.00",
  });
}

const insertCheck = (bookingId: string, haysRef: string, checkedAt: Date) =>
  db.insert(bookingIsellChecks).values({ orgId, bookingId, haysRef, checkedAt, depositPaid: "0.00", balanceDue: "0.00", departureDate: "2027-03-01" });

beforeEach(async () => {
  await truncateAll();
  orgId = (await makeOrg()).id;
  otherOrgId = (await makeOrg()).id;
  userId = (await makeUser({ orgId })).id;
  shopA = await makeBranch(orgId, { name: "A" });
  shopB = await makeBranch(orgId, { name: "B" });
});

describe("balancesRepository.listOwingForIsell", () => {
  it("returns every owing live booking of the scope: not fully paid ones, not lost ones, not other agencies, not past trips", async () => {
    const owing = await deal();
    await deal({ sales: "0.00", hays: "HAY-6000002" }); // no price: not owing
    await deal({ status: "LOST", hays: "HAY-6000003" });
    await deal({ travel: "2026-01-01", hays: "HAY-6000004" }); // already departed: not in Balances
    await deal({ orgId: otherOrgId, hays: "HAY-6000005" });
    const rows = await balancesRepository.listOwingForIsell({ orgId, branchId: null }, TODAY);
    expect(rows.map((r) => r.bookingId)).toEqual([owing.id]);
    expect(rows[0]).toMatchObject({ haysRef: "HAY-6000001", isLive: true });
  });

  it("a shop access sees only that shop's bookings", async () => {
    const a = await deal({ branchId: shopA.id });
    const b = await deal({ branchId: shopB.id, hays: "HAY-6000006" });
    expect((await balancesRepository.listOwingForIsell({ orgId, branchId: shopA.id }, TODAY)).map((r) => r.bookingId)).toEqual([a.id]);
    expect((await balancesRepository.listOwingForIsell({ orgId, branchId: null }, TODAY)).map((r) => r.bookingId).sort()).toEqual([a.id, b.id].sort());
  });
});

describe("isellCheckRequestRepository limit reads", () => {
  it("openRequestBookingIds: only requests still waiting", async () => {
    const waiting = await deal();
    const done = await deal({ hays: "HAY-6000007" });
    for (const [b, ref] of [[waiting, "HAY-6000001"], [done, "HAY-6000007"]] as const) {
      await isellCheckRequestRepository.upsertManual({ orgId, bookingId: b.id, haysRef: ref, todayYmd: TODAY, now: NOW });
    }
    await db.update(bookingIsellCheckRequests).set({ fulfilledAt: NOW }).where(eq(bookingIsellCheckRequests.bookingId, done.id));
    expect([...(await isellCheckRequestRepository.openRequestBookingIds([waiting.id, done.id]))]).toEqual([waiting.id]);
  });

  it("countRequestedOnDay: distinct bookings of the agency requested on the London day, whatever the reason", async () => {
    const a = await deal();
    const b = await deal({ hays: "HAY-6000008" });
    const old = await deal({ hays: "HAY-6000009" });
    await isellCheckRequestRepository.upsertManual({ orgId, bookingId: a.id, haysRef: "HAY-6000001", todayYmd: TODAY, now: NOW });
    await isellCheckRequestRepository.insertIfAbsent({ orgId, bookingId: a.id, haysRef: "HAY-6000001", reason: "after_booking", targetDate: TODAY, firstRequestedOn: TODAY, createdAt: NOW });
    await isellCheckRequestRepository.insertIfAbsent({ orgId, bookingId: b.id, haysRef: "HAY-6000008", reason: "pre_balance", targetDate: TODAY, firstRequestedOn: TODAY, createdAt: NOW });
    await isellCheckRequestRepository.upsertManual({ orgId, bookingId: old.id, haysRef: "HAY-6000009", todayYmd: "2026-12-22", now: new Date("2026-12-22T12:00:00Z") });
    expect(await isellCheckRequestRepository.countRequestedOnDay(orgId, TODAY)).toBe(2);
    expect(await isellCheckRequestRepository.countRequestedOnDay(otherOrgId, TODAY)).toBe(0);
  });
});

describe("isellCheckRequestRepository bulk reads and writes", () => {
  it("checkedTodayBookingIds: a check taken today (London day) or a request fulfilled today counts; yesterday's and unfulfilled ones do not", async () => {
    const a = await deal();
    const b = await deal({ hays: "HAY-6000007" });
    const c = await deal({ hays: "HAY-6000008" });
    const d = await deal({ hays: "HAY-6000009" });
    await insertCheck(a.id, "HAY-6000001", new Date("2026-12-23T08:00:00Z"));
    await insertCheck(c.id, "HAY-6000008", new Date("2026-12-22T08:00:00Z"));
    await db.insert(bookingIsellCheckRequests).values({ orgId, bookingId: b.id, haysRef: "HAY-6000007", reason: "manual", targetDate: TODAY, firstRequestedOn: TODAY, fulfilledAt: new Date("2026-12-23T09:00:00Z") });
    await db.insert(bookingIsellCheckRequests).values({ orgId, bookingId: d.id, haysRef: "HAY-6000009", reason: "manual", targetDate: TODAY, firstRequestedOn: TODAY });
    const found = await isellCheckRequestRepository.checkedTodayBookingIds([a.id, b.id, c.id, d.id], TODAY);
    expect([...found].sort()).toEqual([a.id, b.id].sort());
  });

  it("recentManualRequestBookingIds: only manual requests made inside the window", async () => {
    const a = await deal();
    const b = await deal({ hays: "HAY-6000007" });
    await isellCheckRequestRepository.upsertManual({ orgId, bookingId: a.id, haysRef: "HAY-6000001", todayYmd: TODAY, now: new Date(NOW.getTime() - 4 * 60_000) });
    await isellCheckRequestRepository.upsertManual({ orgId, bookingId: b.id, haysRef: "HAY-6000007", todayYmd: TODAY, now: new Date(NOW.getTime() - 30 * 60_000) });
    const found = await isellCheckRequestRepository.recentManualRequestBookingIds([a.id, b.id], new Date(NOW.getTime() - 10 * 60_000));
    expect([...found]).toEqual([a.id]);
  });

  it("upsertManualMany writes one open reader row per booking and reopens a fulfilled one", async () => {
    const a = await deal();
    const b = await deal({ hays: "HAY-6000007" });
    await db.insert(bookingIsellCheckRequests).values({ orgId, bookingId: a.id, haysRef: "HAY-6000001", reason: "manual", targetDate: TODAY, firstRequestedOn: TODAY, fulfilledAt: new Date("2026-12-23T07:00:00Z"), attempts: 2 });
    const n = await isellCheckRequestRepository.upsertManualMany(orgId, [{ bookingId: a.id, haysRef: "HAY-6000001" }, { bookingId: b.id, haysRef: "HAY-6000007" }], TODAY, NOW);
    expect(n).toBe(2);
    const rows = await db.select().from(bookingIsellCheckRequests).where(and(eq(bookingIsellCheckRequests.orgId, orgId), eq(bookingIsellCheckRequests.reason, "manual")));
    expect(rows).toHaveLength(2);
    for (const r of rows) {
      expect(r).toMatchObject({ dispatchStatus: "reader", fulfilledAt: null, expiredAt: null, attempts: 0, targetDate: TODAY });
      expect(r.createdAt.getTime()).toBe(NOW.getTime());
    }
  });

  it("handles an empty list", async () => {
    expect(await isellCheckRequestRepository.upsertManualMany(orgId, [], TODAY, NOW)).toBe(0);
    expect((await isellCheckRequestRepository.checkedTodayBookingIds([], TODAY)).size).toBe(0);
  });
});
