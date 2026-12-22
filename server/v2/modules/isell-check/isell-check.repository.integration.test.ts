import { beforeEach, describe, expect, it } from "vitest";
import { eq, sql } from "drizzle-orm";
import { db } from "../../config/database";
import { booking, bookingIsellChecks, bookingIsellCheckRequests, orgIntegrationTokens, orgGrokRoutine } from "@shared/schema";
import type { InsertBookingIsellCheck } from "@shared/schema";
import { makeBooking, makeClient, makeOrg, makeTransaction, makeUser, truncateAll } from "../../test/factories";
import { integrationTokenRepository } from "../integration-token/integration-token.repository";
import { grokRoutineRepository } from "../grok-routine/grok-routine.repository";
import { isellCheckRepository, type NewIsellCheck } from "./isell-check.repository";
import { isellCheckRequestRepository } from "./isell-check-request.repository";

// DB-backed (needs the disposable test database; run with `npm run test:integration`).

interface Seed {
  orgA: string;
  orgB: string;
  userA: string;
  bookingA: string;
  bookingB: string;
}

async function makeBookingIn(orgId: string, userId: string, hays_ref: string, over: { booking_status?: "BOOKED" | "LOST"; is_active?: boolean; is_test?: boolean } = {}) {
  const client = await makeClient({ orgId });
  const deal = await makeTransaction({ user_id: userId, org_id: orgId, client_id: client.id, status: "on_booking", is_test: over.is_test ?? false });
  return makeBooking({ transaction_id: deal.id, hays_ref, travel_date: "2027-05-08", booking_status: over.booking_status ?? "BOOKED", is_active: over.is_active ?? true });
}

let seed: Seed;
beforeEach(async () => {
  await truncateAll();
  const orgA = await makeOrg();
  const orgB = await makeOrg();
  const userA = await makeUser({ orgId: orgA.id });
  const userB = await makeUser({ orgId: orgB.id });
  const bookingA = await makeBookingIn(orgA.id, userA.id, "HAY-6765189");
  const bookingB = await makeBookingIn(orgB.id, userB.id, "HAY-6765189");
  seed = { orgA: orgA.id, orgB: orgB.id, userA: userA.id, bookingA: bookingA.id, bookingB: bookingB.id };
});

function check(bookingId: string, orgId: string, checkedAt: string, over: Partial<Omit<InsertBookingIsellCheck, "checkedAt">> = {}): NewIsellCheck {
  return {
    orgId,
    bookingId,
    haysRef: "HAY-6765189",
    checkedAt: new Date(checkedAt),
    currency: "GBP",
    grossPackagePrice: "2780.00",
    grossTotalPrice: "2780.00",
    depositPaid: "2780.00",
    balanceDue: "0.00",
    paymentDueDate: "2026-12-15",
    departureDate: "2026-12-23",
    adults: 2, children: 0, infants: 0, totalPassengers: 2, passengerListCount: 2, leadCount: 1,
    emailPresent: true,
    emailSource: "contact_tab",
    grokFlags: [],
    serverFlags: [],
    snapshot: {
      portfolioId: null, hmBookingReference: "16359427", supplierReference: null, transfersIncluded: false,
      accommodation: { hotelName: "Playa Park Zensation", resort: "Corralejo", nights: 10, roomCode: null, roomType: "apt", boardBasis: "BB" },
      flights: {
        outbound: { flightNumber: "LS521", departureAirport: "NCL", departureDatetime: "2026-12-23T09:30:00+00:00", arrivalAirport: "FUE", arrivalDatetime: "2026-12-23T14:10:00+00:00" },
        return: { flightNumber: "LS522", departureAirport: "FUE", departureDatetime: "2027-01-02T20:00:00+00:00", arrivalAirport: "NCL", arrivalDatetime: "2027-01-03T00:35:00+00:00" },
      },
    },
    ...over,
  };
}

describe("matching a HAY ref", () => {
  it("only sees the asking agency's bookings: the same ref in another agency is invisible", async () => {
    const a = await isellCheckRepository.findLiveByHaysRef(seed.orgA, "HAY-6765189");
    const b = await isellCheckRepository.findLiveByHaysRef(seed.orgB, "HAY-6765189");
    expect(a.map((m) => m.bookingId)).toEqual([seed.bookingA]);
    expect(b.map((m) => m.bookingId)).toEqual([seed.bookingB]);
    expect(await isellCheckRepository.findLiveInOrg(seed.orgA, [seed.bookingB])).toEqual([]);
  });

  it("ignores lost, inactive and test-deal bookings, and returns two live bookings so the service can call it ambiguous", async () => {
    await makeBookingIn(seed.orgA, seed.userA, "HAY-7000001", { booking_status: "LOST" });
    await makeBookingIn(seed.orgA, seed.userA, "HAY-7000001", { is_active: false });
    await makeBookingIn(seed.orgA, seed.userA, "HAY-7000001", { is_test: true });
    expect(await isellCheckRepository.findLiveByHaysRef(seed.orgA, "HAY-7000001")).toEqual([]);
    await makeBookingIn(seed.orgA, seed.userA, "HAY-7000002");
    await makeBookingIn(seed.orgA, seed.userA, "HAY-7000002");
    expect(await isellCheckRepository.findLiveByHaysRef(seed.orgA, "HAY-7000002")).toHaveLength(2);
  });
});

describe("stale guard (insertIfNewest)", () => {
  it("first check is stored as first, a newer one as not first, an older or equal one is refused", async () => {
    const first = await isellCheckRepository.insertIfNewest(check(seed.bookingA, seed.orgA, "2026-12-18T09:00:00Z"));
    expect(first?.first).toBe(true);
    const newer = await isellCheckRepository.insertIfNewest(check(seed.bookingA, seed.orgA, "2026-12-18T10:00:00Z"));
    expect(newer?.first).toBe(false);
    expect(await isellCheckRepository.insertIfNewest(check(seed.bookingA, seed.orgA, "2026-12-18T09:30:00Z"))).toBeNull();
    expect(await isellCheckRepository.insertIfNewest(check(seed.bookingA, seed.orgA, "2026-12-18T10:00:00Z"))).toBeNull();
    const rows = await db.select().from(bookingIsellChecks).where(eq(bookingIsellChecks.bookingId, seed.bookingA));
    expect(rows).toHaveLength(2);
  });

  it("concurrent pushes with the same checked_at: exactly one is stored", async () => {
    const results = await Promise.all(
      Array.from({ length: 8 }, () => isellCheckRepository.insertIfNewest(check(seed.bookingA, seed.orgA, "2026-12-18T09:00:00Z"))),
    );
    expect(results.filter((r) => r !== null)).toHaveLength(1);
    expect(await db.select().from(bookingIsellChecks).where(eq(bookingIsellChecks.bookingId, seed.bookingA))).toHaveLength(1);
  });

  it("concurrent pushes with different checked_at: the newest always ends up latest and no older one is stored after it", async () => {
    // Several rounds, each in a different arrival order, so a race would show up reliably.
    const stamps = ["09:00", "09:05", "09:10", "09:15", "09:20", "09:25"];
    const orders = [stamps, [...stamps].reverse(), ["09:10", "09:25", "09:00", "09:20", "09:05", "09:15"], ["09:20", "09:00", "09:25", "09:05", "09:15", "09:10"]];
    for (const order of orders) {
      await db.delete(bookingIsellChecks).where(eq(bookingIsellChecks.bookingId, seed.bookingA));
      await Promise.all(order.map((s) => isellCheckRepository.insertIfNewest(check(seed.bookingA, seed.orgA, `2026-12-18T${s}:00Z`))));
      const latest = await isellCheckRepository.latestForBooking(seed.orgA, seed.bookingA);
      expect(latest?.checkedAt.toISOString()).toBe("2026-12-18T09:25:00.000Z");
      // Every stored row was newer than all rows stored before it (received_at is the insert instant, in lock order).
      const rows = await db.select().from(bookingIsellChecks).where(eq(bookingIsellChecks.bookingId, seed.bookingA));
      const sorted = [...rows].sort((x, y) => x.receivedAt.getTime() - y.receivedAt.getTime());
      for (let i = 1; i < sorted.length; i++) expect(sorted[i].checkedAt.getTime()).toBeGreaterThan(sorted[i - 1].checkedAt.getTime());
    }
  });

  it("the guard is per booking: another booking's newer check does not make this one stale", async () => {
    await isellCheckRepository.insertIfNewest(check(seed.bookingB, seed.orgB, "2026-12-18T12:00:00Z"));
    expect(await isellCheckRepository.insertIfNewest(check(seed.bookingA, seed.orgA, "2026-12-18T09:00:00Z"))).not.toBeNull();
  });

  it("stores money as numeric(10,2) and keeps no personal columns", async () => {
    await isellCheckRepository.insertIfNewest(check(seed.bookingA, seed.orgA, "2026-12-18T09:00:00Z", { depositPaid: "500.00", balanceDue: "1285.08", grossTotalPrice: "1785.08" }));
    const [row] = await db.select().from(bookingIsellChecks);
    expect(row.balanceDue).toBe("1285.08");
    const columns = Object.keys(row).join(" ").toLowerCase();
    for (const forbidden of ["first_name", "firstname", "last_name", "lastname", "birth", "dob", "account_holder", "accountholder", "email_address", "emailaddress"]) expect(columns).not.toContain(forbidden);
    expect(Object.keys(row)).toContain("emailPresent");
  });

  it("history is kept newest first, scoped to the agency, and the purge removes only old checks", async () => {
    await isellCheckRepository.insertIfNewest(check(seed.bookingA, seed.orgA, "2024-01-01T09:00:00Z"));
    await isellCheckRepository.insertIfNewest(check(seed.bookingA, seed.orgA, "2026-12-01T09:00:00Z"));
    await isellCheckRepository.insertIfNewest(check(seed.bookingA, seed.orgA, "2026-12-10T09:00:00Z"));
    const since = new Date("2025-01-01T00:00:00Z");
    expect((await isellCheckRepository.listForBooking(seed.orgA, seed.bookingA, since)).map((r) => r.checkedAt.toISOString().slice(0, 10))).toEqual(["2026-12-10", "2026-12-01"]);
    expect(await isellCheckRepository.listForBooking(seed.orgB, seed.bookingA, new Date(0))).toEqual([]);
    expect(await isellCheckRepository.purgeOlderThan(since)).toBe(1);
    expect(await db.select().from(bookingIsellChecks)).toHaveLength(2);
  });

  it("deleting the booking deletes its checks and requests (cascade)", async () => {
    await isellCheckRepository.insertIfNewest(check(seed.bookingA, seed.orgA, "2026-12-18T09:00:00Z"));
    await isellCheckRequestRepository.insertIfAbsent({ orgId: seed.orgA, bookingId: seed.bookingA, haysRef: "HAY-6765189", reason: "after_booking", targetDate: "2026-12-20", firstRequestedOn: "2026-12-20" });
    await db.delete(booking).where(eq(booking.id, seed.bookingA));
    expect(await db.select().from(bookingIsellChecks)).toHaveLength(0);
    expect(await db.select().from(bookingIsellCheckRequests)).toHaveLength(0);
  });
});

describe("overview checks", () => {
  it("stores an overview row with the booking-detail columns null, scope overview, and reads it back as the latest", async () => {
    const overview = check(seed.bookingA, seed.orgA, "2026-12-20T09:00:00Z", {
      scope: "overview",
      grossPackagePrice: null,
      grossTotalPrice: null,
      depositPaid: "500.00",
      balanceDue: "1285.08",
      adults: null, children: null, infants: null, totalPassengers: null, passengerListCount: null, leadCount: null,
      emailPresent: null,
      emailSource: null,
      snapshot: null,
    });
    await isellCheckRepository.insertIfNewest(check(seed.bookingA, seed.orgA, "2026-12-15T13:15:00Z"));
    expect(await isellCheckRepository.insertIfNewest(overview)).not.toBeNull();
    const latest = await isellCheckRepository.latestForBooking(seed.orgA, seed.bookingA);
    expect(latest).toMatchObject({ scope: "overview", depositPaid: "500.00", balanceDue: "1285.08", grossTotalPrice: null, adults: null, emailPresent: null, snapshot: null });
    // A full row stored without a scope defaults to "full".
    const history = await isellCheckRepository.listForBooking(seed.orgA, seed.bookingA, new Date("2020-01-01T00:00:00Z"));
    expect(history.map((h) => h.scope)).toEqual(["overview", "full"]);
  });
});

describe("requests", () => {
  const req = (over: Record<string, unknown> = {}) => ({ orgId: seed.orgA, bookingId: seed.bookingA, haysRef: "HAY-6765189", reason: "after_booking" as const, targetDate: "2026-12-20", firstRequestedOn: "2026-12-20", ...over });

  it("insert-if-absent: the same (booking, reason, target date) is recorded once, concurrently too; another date or reason is a new row", async () => {
    const results = await Promise.all(Array.from({ length: 5 }, () => isellCheckRequestRepository.insertIfAbsent(req())));
    expect(results.filter((r) => r !== null)).toHaveLength(1);
    expect(await isellCheckRequestRepository.insertIfAbsent(req({ targetDate: "2026-12-21" }))).not.toBeNull();
    expect(await isellCheckRequestRepository.insertIfAbsent(req({ reason: "pre_balance" }))).not.toBeNull();
    expect(await db.select().from(bookingIsellCheckRequests)).toHaveLength(3);
  });

  it("open requests are per agency and per ref; pending list skips lost bookings and fulfilled or expired requests", async () => {
    await isellCheckRequestRepository.insertIfAbsent(req());
    await isellCheckRequestRepository.insertIfAbsent(req({ orgId: seed.orgB, bookingId: seed.bookingB }));
    expect((await isellCheckRequestRepository.findOpenByRef(seed.orgA, "HAY-6765189")).map((r) => r.bookingId)).toEqual([seed.bookingA]);
    expect((await isellCheckRequestRepository.listOpenForOrg(seed.orgA, "2026-12-20")).map((r) => r.bookingId)).toEqual([seed.bookingA]);
    expect((await isellCheckRequestRepository.listOpenForOrg(seed.orgB, "2026-12-20")).map((r) => r.bookingId)).toEqual([seed.bookingB]);
    // After the travel date (2027-05-08) the booking has departed and its open request is no longer listed.
    expect(await isellCheckRequestRepository.listOpenForOrg(seed.orgA, "2027-05-09")).toEqual([]);

    await db.update(booking).set({ booking_status: "LOST" }).where(eq(booking.id, seed.bookingA));
    expect(await isellCheckRequestRepository.listOpenForOrg(seed.orgA, "2026-12-20")).toEqual([]);
    await db.update(booking).set({ booking_status: "BOOKED" }).where(eq(booking.id, seed.bookingA));

    await db.update(bookingIsellCheckRequests).set({ expiredAt: sql`now()` }).where(eq(bookingIsellCheckRequests.bookingId, seed.bookingA));
    expect(await isellCheckRequestRepository.findOpenByRef(seed.orgA, "HAY-6765189")).toEqual([]);
  });

  it("a check fulfils open requests first asked on or before the check's London date, and no others", async () => {
    await isellCheckRequestRepository.insertIfAbsent(req({ targetDate: "2026-12-10", firstRequestedOn: "2026-12-10" }));
    await isellCheckRequestRepository.insertIfAbsent(req({ reason: "pre_balance", targetDate: "2026-12-30", firstRequestedOn: "2026-12-30" }));
    const stored = await isellCheckRepository.insertIfNewest(check(seed.bookingA, seed.orgA, "2026-12-18T09:00:00Z"));
    const fulfilled = await isellCheckRequestRepository.fulfilOpenForBooking(seed.bookingA, stored!.id, "2026-12-18");
    expect(fulfilled).toHaveLength(1);
    const open = await isellCheckRequestRepository.findOpenByRef(seed.orgA, "HAY-6765189");
    expect(open.map((r) => r.reason)).toEqual(["pre_balance"]);
    const [done] = await db.select().from(bookingIsellCheckRequests).where(eq(bookingIsellCheckRequests.id, fulfilled[0]));
    expect(done.fulfilledCheckId).toBe(stored!.id);
  });
});

describe("integration tokens", () => {
  it("looks a token up by hash with its agency's active flag, revokes only inside the agency, and throttles last_used_at", async () => {
    const row = await integrationTokenRepository.insert({ orgId: seed.orgA, kind: "isell_check", name: "Grok", tokenHash: "a".repeat(64), tokenPrefix: "ab12cd34", createdBy: seed.userA });
    expect(await integrationTokenRepository.findByHash("b".repeat(64))).toBeNull();
    expect(await integrationTokenRepository.findByHash("a".repeat(64))).toMatchObject({ id: row.id, orgId: seed.orgA, orgIsActive: true, revokedAt: null });

    await integrationTokenRepository.touchLastUsed(row.id);
    const [first] = await db.select().from(orgIntegrationTokens).where(eq(orgIntegrationTokens.id, row.id));
    expect(first.lastUsedAt).not.toBeNull();
    await integrationTokenRepository.touchLastUsed(row.id);
    const [second] = await db.select().from(orgIntegrationTokens).where(eq(orgIntegrationTokens.id, row.id));
    expect(second.lastUsedAt!.getTime()).toBe(first.lastUsedAt!.getTime());

    expect(await integrationTokenRepository.revoke(seed.orgB, row.id, null)).toBe(false);
    expect(await integrationTokenRepository.revoke(seed.orgA, row.id, seed.userA)).toBe(true);
    expect(await integrationTokenRepository.revoke(seed.orgA, row.id, seed.userA)).toBe(false);
    expect((await integrationTokenRepository.findByHash("a".repeat(64)))?.revokedAt).not.toBeNull();
    expect((await integrationTokenRepository.listByOrg(seed.orgA, "isell_check")).map((t) => t.id)).toEqual([row.id]);
    expect(await integrationTokenRepository.listByOrg(seed.orgB, "isell_check")).toEqual([]);
  });

  it("a deactivated agency shows as inactive on the token lookup", async () => {
    await integrationTokenRepository.insert({ orgId: seed.orgA, kind: "isell_check", name: "Grok", tokenHash: "c".repeat(64), tokenPrefix: "ab12cd34" });
    await db.execute(sql`UPDATE organization SET is_active = false WHERE id = ${seed.orgA}`);
    expect((await integrationTokenRepository.findByHash("c".repeat(64)))?.orgIsActive).toBe(false);
  });

  it("the token hash is unique", async () => {
    await integrationTokenRepository.insert({ orgId: seed.orgA, kind: "isell_check", name: "One", tokenHash: "d".repeat(64), tokenPrefix: "ab12cd34" });
    await expect(integrationTokenRepository.insert({ orgId: seed.orgB, kind: "isell_check", name: "Two", tokenHash: "d".repeat(64), tokenPrefix: "ab12cd34" })).rejects.toThrow();
  });
});

describe("grok routine", () => {
  it("one setup per agency: upsert replaces, trigger status is recorded", async () => {
    await grokRoutineRepository.upsert(seed.orgA, { webhookUrl: "https://example.test/hook", encryptedSecret: "iv:tag:data", enabled: true });
    const replaced = await grokRoutineRepository.upsert(seed.orgA, { webhookUrl: "https://example.test/other", encryptedSecret: "iv:tag:data2", enabled: false });
    expect(replaced).toMatchObject({ webhookUrl: "https://example.test/other", enabled: false });
    await grokRoutineRepository.recordTrigger(seed.orgA, "failed", "timeout");
    expect(await grokRoutineRepository.findByOrg(seed.orgA)).toMatchObject({ lastStatus: "failed", lastError: "timeout" });
    expect(await grokRoutineRepository.findByOrg(seed.orgB)).toBeNull();
    expect(await db.select().from(orgGrokRoutine)).toHaveLength(1);
  });
});
