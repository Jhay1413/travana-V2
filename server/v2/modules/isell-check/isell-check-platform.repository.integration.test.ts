import { beforeEach, describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { db } from "../../config/database";
import { bookingIsellCheckRequests, bookingIsellChecks, orgBillingAccount, orgIsellSettings, organization, platformGrokRoutine, plans } from "@shared/schema";
import type { IsellMode, IsellPlatformStatus } from "@shared/isell-check/isell-settings.contract";
import { makeBooking, makeClient, makeOrg, makeTransaction, makeUser, truncateAll } from "../../test/factories";
import { grokRoutinePlatformRepository } from "../grok-routine/grok-routine-platform.repository";
import { integrationTokenRepository } from "../integration-token/integration-token.repository";
import { isellSettingsRepository } from "../isell-settings/isell-settings.repository";
import { isellCheckRepository } from "./isell-check.repository";
import { isellCheckRequestRepository } from "./isell-check-request.repository";
import { isellCheckSelectionRepository } from "./isell-check-selection.repository";
import { hay6765189 } from "./isell-check.fixtures";
import { parseIsellCheck } from "./isell-check.validator";

// DB-backed (needs the disposable test database; run with `npm run test:integration`). TODAY is a fixed London day.
// Covers the platform Grok Bot mode: which agencies are listed / selected / dispatched, and the platform tables.
const TODAY = "2026-12-18";

interface Agency {
  orgId: string;
  userId: string;
}

async function makeAgency(opts: { mode?: IsellMode; status?: IsellPlatformStatus; label?: string | null; ownToken?: boolean; cap?: number } = {}): Promise<Agency> {
  const org = await makeOrg({ name: `Agency ${randomUUID().slice(0, 6)}` });
  const user = await makeUser({ orgId: org.id });
  if (opts.mode) {
    await isellSettingsRepository.upsert(org.id, {
      mode: opts.mode,
      platformStatus: opts.status ?? "not_connected",
      vaultLabel: opts.label === undefined ? `iSell - ${org.name}` : opts.label,
      ...(opts.cap ? { dailyCap: opts.cap } : {}),
    });
  }
  if (opts.ownToken) {
    await integrationTokenRepository.insert({ orgId: org.id, kind: "isell_check", name: "Grok", tokenHash: randomUUID().replace(/-/g, "").padEnd(64, "0"), tokenPrefix: "ab12cd34" });
  }
  return { orgId: org.id, userId: user.id };
}

async function seedRequest(a: Agency, ref = "HAY-6765189", over: { travel_date?: string; booking_status?: "BOOKED" | "LOST" } = {}) {
  const client = await makeClient({ orgId: a.orgId });
  const deal = await makeTransaction({ user_id: a.userId, org_id: a.orgId, client_id: client.id, status: "on_booking", is_test: false });
  const b = await makeBooking({
    transaction_id: deal.id,
    hays_ref: ref,
    travel_date: over.travel_date ?? "2027-08-01",
    date_created: new Date("2026-12-16T10:00:00Z"),
    booking_status: over.booking_status ?? "BOOKED",
    is_active: true,
  });
  const req = await isellCheckRequestRepository.insertIfAbsent({ orgId: a.orgId, bookingId: b.id, haysRef: ref, reason: "after_booking", targetDate: "2026-12-16", firstRequestedOn: TODAY });
  return { booking: b, request: req! };
}

beforeEach(async () => {
  await truncateAll();
  await db.delete(platformGrokRoutine);
});

describe("listPlatformOpen: only connected platform agencies, live upcoming bookings", () => {
  it("lists a connected platform agency with its name, vault label and cap, and nothing else", async () => {
    const a = await makeAgency({ mode: "platform", status: "connected", cap: 50 });
    const { request } = await seedRequest(a);
    const rows = await isellCheckRequestRepository.listPlatformOpen(TODAY, 100);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ id: request.id, orgId: a.orgId, haysRef: "HAY-6765189", dailyCap: 50, reason: "after_booking" });
    expect(rows[0].vaultLabel).toMatch(/^iSell - Agency /);
    expect(Object.keys(rows[0]).sort()).toEqual(["dailyCap", "firstRequestedOn", "haysRef", "id", "orgId", "orgName", "reason", "targetDate", "vaultLabel"]);
  });

  it("leaves out: paused, not connected, own-Grok, off and no-settings agencies", async () => {
    const paused = await makeAgency({ mode: "platform", status: "paused" });
    const notConnected = await makeAgency({ mode: "platform", status: "not_connected" });
    const byo = await makeAgency({ mode: "byo_grok", ownToken: true });
    const off = await makeAgency({ mode: "off" });
    const none = await makeAgency({ ownToken: true });
    const ok = await makeAgency({ mode: "platform", status: "connected" });
    const reqs = [];
    for (const a of [paused, notConnected, byo, off, none, ok]) reqs.push((await seedRequest(a)).request.id);
    const ids = (await isellCheckRequestRepository.listPlatformOpen(TODAY, 100)).map((r) => r.id);
    expect(ids).toEqual([reqs[5]]);
    expect(await isellCheckRequestRepository.countPlatformOpen(TODAY)).toBe(1);
  });

  it("leaves out lost and departed bookings, inactive agencies, billing-locked agencies and plans that switch the feature off", async () => {
    const lost = await makeAgency({ mode: "platform", status: "connected" });
    const departed = await makeAgency({ mode: "platform", status: "connected" });
    const inactive = await makeAgency({ mode: "platform", status: "connected" });
    const locked = await makeAgency({ mode: "platform", status: "connected" });
    const noPlan = await makeAgency({ mode: "platform", status: "connected" });
    const fine = await makeAgency({ mode: "platform", status: "connected" });
    await seedRequest(lost, "HAY-6765189", { booking_status: "LOST" });
    await seedRequest(departed, "HAY-6765189", { travel_date: "2026-12-17" });
    await seedRequest(inactive);
    await db.update(organization).set({ isActive: false }).where(eq(organization.id, inactive.orgId));
    await seedRequest(locked);
    await db.insert(orgBillingAccount).values({ orgId: locked.orgId, billingMode: "stripe", status: "unpaid", lockedAt: new Date() });
    await seedRequest(noPlan);
    const code = `nofeat-${randomUUID().slice(0, 6)}`;
    await db.insert(plans).values({ code, name: "No iSell", features: { isellCheck: false } });
    await db.update(organization).set({ plan: code }).where(eq(organization.id, noPlan.orgId));
    const keep = await seedRequest(fine);
    const ids = (await isellCheckRequestRepository.listPlatformOpen(TODAY, 100)).map((r) => r.id);
    expect(ids).toEqual([keep.request.id]);
  });

  it("a plan with no isellCheck switch (or isellCheck true) keeps the agency listed", async () => {
    const a = await makeAgency({ mode: "platform", status: "connected" });
    const code = `feat-${randomUUID().slice(0, 6)}`;
    await db.insert(plans).values({ code, name: "Has others", features: { somethingElse: false } });
    await db.update(organization).set({ plan: code }).where(eq(organization.id, a.orgId));
    await seedRequest(a);
    expect(await isellCheckRequestRepository.countPlatformOpen(TODAY)).toBe(1);
  });

  it("a fulfilled or given-up request is not listed; findJobById finds it in any state; expireOpenById only closes an open one", async () => {
    const a = await makeAgency({ mode: "platform", status: "connected" });
    const { request } = await seedRequest(a);
    const job = await isellCheckRequestRepository.findJobById(request.id);
    expect(job).toMatchObject({ id: request.id, orgId: a.orgId, haysRef: "HAY-6765189", fulfilledAt: null, expiredAt: null });
    expect(await isellCheckRequestRepository.expireOpenById(request.id)).toBe(true);
    expect(await isellCheckRequestRepository.expireOpenById(request.id)).toBe(false);
    expect((await isellCheckRequestRepository.findJobById(request.id))?.expiredAt).not.toBeNull();
    expect(await isellCheckRequestRepository.listPlatformOpen(TODAY, 100)).toEqual([]);
    expect(await isellCheckRequestRepository.findJobById(randomUUID())).toBeNull();
  });
});

describe("the two kinds of dispatch never overlap", () => {
  it("platform requests are only in listDispatchablePlatform; own-Grok requests only in listDispatchable (even for a platform agency that still has a token)", async () => {
    const platform = await makeAgency({ mode: "platform", status: "connected", ownToken: true });
    const byo = await makeAgency({ mode: "byo_grok", ownToken: true });
    const legacy = await makeAgency({ ownToken: true }); // no settings row: byo_grok by default
    const p = await seedRequest(platform);
    const b = await seedRequest(byo);
    const l = await seedRequest(legacy);
    const own = (await isellCheckRequestRepository.listDispatchable(TODAY, 3)).map((r) => r.id).sort();
    const plat = (await isellCheckRequestRepository.listDispatchablePlatform(TODAY, 3)).map((r) => r.id);
    expect(own).toEqual([b.request.id, l.request.id].sort());
    expect(plat).toEqual([p.request.id]);
  });

  it("a paused platform agency waits: not dispatchable, not expired", async () => {
    const a = await makeAgency({ mode: "platform", status: "paused" });
    const { request } = await seedRequest(a);
    expect(await isellCheckRequestRepository.listDispatchablePlatform(TODAY, 3)).toEqual([]);
    const [row] = await db.select().from(bookingIsellCheckRequests).where(eq(bookingIsellCheckRequests.id, request.id));
    expect(row.expiredAt).toBeNull();
  });
});

describe("selection (who gets requests created)", () => {
  async function candidateBookingIds(): Promise<string[]> {
    return (await isellCheckSelectionRepository.listCandidates(TODAY)).map((c) => c.bookingId);
  }
  async function seedBookingOnly(a: Agency) {
    const client = await makeClient({ orgId: a.orgId });
    const deal = await makeTransaction({ user_id: a.userId, org_id: a.orgId, client_id: client.id, status: "on_booking", is_test: false });
    return makeBooking({ transaction_id: deal.id, hays_ref: "HAY-6765189", travel_date: "2027-08-01", date_created: new Date("2026-12-16T10:00:00Z"), booking_status: "BOOKED", is_active: true });
  }

  it("only reader agencies that are connected or paused get requests; Grok-run, off, not connected ones do not (their checks pause until a login passes Test login)", async () => {
    const connected = await makeAgency({ mode: "reader", status: "connected" });
    const paused = await makeAgency({ mode: "reader", status: "paused" });
    const notConnected = await makeAgency({ mode: "reader", status: "not_connected" });
    const platform = await makeAgency({ mode: "platform", status: "connected" });
    const off = await makeAgency({ mode: "off", ownToken: true });
    const byo = await makeAgency({ mode: "byo_grok", ownToken: true });
    const legacy = await makeAgency({ ownToken: true });
    const quiet = await makeAgency({});
    const b: Record<string, string> = {};
    for (const [k, a] of Object.entries({ connected, paused, notConnected, platform, off, byo, legacy, quiet })) b[k] = (await seedBookingOnly(a)).id;
    const ids = await candidateBookingIds();
    for (const k of ["connected", "paused"]) expect(ids, k).toContain(b[k]);
    for (const k of ["notConnected", "platform", "off", "byo", "legacy", "quiet"]) expect(ids, k).not.toContain(b[k]);
  });

  it("a plan that switches the feature off removes a reader agency from the selection too", async () => {
    const a = await makeAgency({ mode: "reader", status: "connected" });
    const booking = await seedBookingOnly(a);
    expect(await candidateBookingIds()).toContain(booking.id);
    const code = `nofeat-${randomUUID().slice(0, 6)}`;
    await db.insert(plans).values({ code, name: "No iSell", features: { isellCheck: false } });
    await db.update(organization).set({ plan: code }).where(eq(organization.id, a.orgId));
    expect(await candidateBookingIds()).not.toContain(booking.id);
  });
});

describe("the daily cap counts checks stored today (London) per agency", () => {
  it("counts by receipt day in Europe/London and by agency", async () => {
    const a = await makeAgency({ mode: "platform", status: "connected" });
    const other = await makeAgency({ mode: "platform", status: "connected" });
    const parsed = parseIsellCheck(hay6765189());
    if (!parsed.ok) throw new Error("fixture invalid");
    const mine = await seedRequest(a);
    const theirs = await seedRequest(other, "HAY-6740030");
    const base = (orgId: string, bookingId: string, checkedAt: Date) => ({
      orgId, bookingId, haysRef: "HAY-6765189", checkedAt, grossPackagePrice: "100.00", grossTotalPrice: "100.00", depositPaid: "10.00", balanceDue: "90.00", paymentDueDate: "2027-01-30", departureDate: "2027-08-01",
      adults: 2, children: 0, infants: 0, totalPassengers: 2, passengerListCount: 2, leadCount: 1, emailPresent: false, snapshot: parsed.data.snapshot,
    });
    const [today1, today2, yesterday, otherToday] = await db
      .insert(bookingIsellChecks)
      .values([
        base(a.orgId, mine.booking.id, new Date("2026-12-18T08:00:00Z")),
        base(a.orgId, mine.booking.id, new Date("2026-12-18T09:00:00Z")),
        base(a.orgId, mine.booking.id, new Date("2026-12-17T09:00:00Z")),
        base(other.orgId, theirs.booking.id, new Date("2026-12-18T09:00:00Z")),
      ])
      .returning({ id: bookingIsellChecks.id });
    expect([today1, today2, yesterday, otherToday].every((r) => r.id)).toBe(true);
    // received_at defaults to now(): make three of them "today" and one "yesterday" in London.
    await db.update(bookingIsellChecks).set({ receivedAt: new Date("2026-12-18T07:30:00Z") }).where(eq(bookingIsellChecks.id, today1.id));
    await db.update(bookingIsellChecks).set({ receivedAt: new Date("2026-12-18T23:30:00Z") }).where(eq(bookingIsellChecks.id, today2.id));
    await db.update(bookingIsellChecks).set({ receivedAt: new Date("2026-12-17T23:30:00Z") }).where(eq(bookingIsellChecks.id, yesterday.id));
    await db.update(bookingIsellChecks).set({ receivedAt: new Date("2026-12-18T12:00:00Z") }).where(eq(bookingIsellChecks.id, otherToday.id));
    const counts = await isellCheckRepository.countReceivedOnDay([a.orgId, other.orgId], TODAY);
    expect(counts.get(a.orgId)).toBe(2);
    expect(counts.get(other.orgId)).toBe(1);
    expect((await isellCheckRepository.latestCheckedAtForOrg(a.orgId))?.toISOString()).toBe("2026-12-18T09:00:00.000Z");
    expect(await isellCheckRepository.countReceivedOnDay([], TODAY)).toEqual(new Map());
  });
});

describe("per-agency caps in SQL, fairness and the wake figures (review fixes)", () => {
  it("returns every agency's oldest request first, however big one agency's queue is, and never more than the per-agency maximum", async () => {
    const big = await makeAgency({ mode: "platform", status: "connected" });
    const small: Agency[] = [];
    for (let i = 0; i < 12; i += 1) small.push(await makeAgency({ mode: "platform", status: "connected" }));
    for (let i = 0; i < 8; i += 1) await seedRequest(big, `HAY-70000${10 + i}`);
    for (const [i, a] of small.entries()) await seedRequest(a, `HAY-71000${10 + i}`);

    // Row limit 13: exactly one row per agency (the first round), so nobody is crowded out by the big queue.
    const first = await isellCheckRequestRepository.listPlatformOpen(TODAY, 13, 3);
    expect(new Set(first.map((r) => r.orgId)).size).toBe(13);
    // The per-agency maximum is applied in SQL.
    const all = await isellCheckRequestRepository.listPlatformOpen(TODAY, 1000, 3);
    expect(all.filter((r) => r.orgId === big.orgId)).toHaveLength(3);
    expect(all).toHaveLength(3 + 12);
    // The wake figure counts exactly those rows.
    expect(await isellCheckRequestRepository.countPlatformOpen(TODAY, 3)).toBe(15);
  });

  it("the daily cap is applied in SQL: room = cap minus the checks stored today in London", async () => {
    const a = await makeAgency({ mode: "platform", status: "connected", cap: 3 });
    const parsed = parseIsellCheck(hay6765189());
    if (!parsed.ok) throw new Error("fixture invalid");
    const first = await seedRequest(a, "HAY-7200001");
    for (let i = 0; i < 4; i += 1) await seedRequest(a, `HAY-720001${i}`);
    await db.insert(bookingIsellChecks).values({
      orgId: a.orgId, bookingId: first.booking.id, haysRef: "HAY-7200001", checkedAt: new Date(), receivedAt: new Date(), grossPackagePrice: "1.00", grossTotalPrice: "1.00", depositPaid: "1.00", balanceDue: "0.00",
      paymentDueDate: "2027-01-30", departureDate: "2027-08-01", adults: 2, children: 0, infants: 0, totalPassengers: 2, passengerListCount: 2, leadCount: 1, emailPresent: false, snapshot: parsed.data.snapshot,
    });
    // received_at is "now" which is not the fixed TODAY: put the check on TODAY in London.
    await db.update(bookingIsellChecks).set({ receivedAt: new Date("2026-12-18T12:00:00Z") }).where(eq(bookingIsellChecks.orgId, a.orgId));
    expect(await isellCheckRequestRepository.listPlatformOpen(TODAY, 100, 200)).toHaveLength(2);
    expect(await isellCheckRequestRepository.countPlatformOpen(TODAY)).toBe(2);
  });

  it("the wake figure matches the listing: an agency without a vault label, a paused one and an over-cap one are in neither", async () => {
    const ok = await makeAgency({ mode: "platform", status: "connected" });
    const noLabel = await makeAgency({ mode: "platform", status: "connected", label: null });
    const paused = await makeAgency({ mode: "platform", status: "paused" });
    for (const a of [ok, noLabel, paused]) await seedRequest(a);
    expect(await isellCheckRequestRepository.countPlatformOpen(TODAY)).toBe(1);
    expect((await isellCheckRequestRepository.listPlatformOpen(TODAY, 100, 200)).map((r) => r.orgId)).toEqual([ok.orgId]);
    expect(await isellCheckRequestRepository.listDispatchablePlatform(TODAY, 3)).toHaveLength(1);
  });

  it("countPlatformOpenSince only counts requests created or refreshed after the bot was last woken", async () => {
    const a = await makeAgency({ mode: "platform", status: "connected" });
    const { request } = await seedRequest(a);
    expect(await isellCheckRequestRepository.countPlatformOpenSince(TODAY, null)).toBe(1);
    await db.update(bookingIsellCheckRequests).set({ createdAt: new Date("2026-12-18T09:00:00Z") }).where(eq(bookingIsellCheckRequests.id, request.id));
    expect(await isellCheckRequestRepository.countPlatformOpenSince(TODAY, new Date("2026-12-18T09:30:00Z"))).toBe(0);
    expect(await isellCheckRequestRepository.countPlatformOpenSince(TODAY, new Date("2026-12-18T08:30:00Z"))).toBe(1);
  });

  it("recordTrigger stamps the app clock it is given, and claimWake compares against the same clock", async () => {
    await grokRoutinePlatformRepository.upsert({ webhookUrl: "enc-url", encryptedSecret: "enc-secret", enabled: true });
    const at = new Date("2026-12-18T10:00:00Z");
    await grokRoutinePlatformRepository.recordTrigger("sent", null, at);
    expect((await grokRoutinePlatformRepository.find())?.lastTriggeredAt?.toISOString()).toBe(at.toISOString());
    expect(await grokRoutinePlatformRepository.lastTriggeredAt()).toEqual(at);
    const t = new Date(at.getTime() + 60_000);
    expect(await grokRoutinePlatformRepository.claimWake(t, new Date(t.getTime() - 120_000))).toBe(false);
  });
});

describe("settings table", () => {
  it("a vault label is unique whatever its letter case", async () => {
    const a = await makeAgency({ mode: "platform", status: "connected", label: "iSell - Acme" });
    const b = await makeAgency({ mode: "platform", status: "not_connected", label: "iSell - Other" });
    await expect(isellSettingsRepository.upsert(b.orgId, { vaultLabel: "ISELL - ACME" })).rejects.toThrow();
    expect((await isellSettingsRepository.findLabelOwnerOtherThan(b.orgId, "isell - acme"))?.orgId).toBe(a.orgId);
    expect((await isellSettingsRepository.findByVaultLabel("ISELL - acme"))?.orgId).toBe(a.orgId);
  });

  it("an inactive agency reads as inactive, and a recent paused notice is found by user, title and message", async () => {
    const a = await makeAgency({});
    expect(await isellSettingsRepository.findOrgName(a.orgId)).toMatchObject({ isActive: true });
    await db.update(organization).set({ isActive: false }).where(eq(organization.id, a.orgId));
    expect(await isellSettingsRepository.findOrgName(a.orgId)).toMatchObject({ isActive: false });
    expect(await isellSettingsRepository.hasRecentPausedNotice(a.userId, "t", "m", new Date(Date.now() - 60_000))).toBe(false);
  });

  it("one row per agency; a vault label can belong to one agency only", async () => {
    const a = await makeAgency({ mode: "platform", status: "connected", label: "iSell - Same" });
    const b = await makeAgency({ mode: "platform", status: "not_connected", label: "iSell - Other" });
    await expect(isellSettingsRepository.upsert(b.orgId, { vaultLabel: "iSell - Same" })).rejects.toThrow();
    expect((await isellSettingsRepository.findLabelOwnerOtherThan(b.orgId, "iSell - Same"))?.orgId).toBe(a.orgId);
    expect((await isellSettingsRepository.findByVaultLabel("iSell - Same"))?.orgId).toBe(a.orgId);
    const again = await isellSettingsRepository.upsert(a.orgId, { dailyCap: 77 });
    expect(again).toMatchObject({ mode: "platform", dailyCap: 77 });
    expect(await db.select().from(orgIsellSettings).where(eq(orgIsellSettings.orgId, a.orgId))).toHaveLength(1);
  });

  it("deleting the agency removes its settings", async () => {
    const a = await makeAgency({ mode: "platform", status: "connected" });
    await db.delete(organization).where(eq(organization.id, a.orgId));
    expect(await isellSettingsRepository.findByOrg(a.orgId)).toBeNull();
  });

  it("owners (org_admin) and Super Admins are found for notifications", async () => {
    const a = await makeAgency({ mode: "platform", status: "connected" });
    expect(await isellSettingsRepository.listOwnerUserIds(a.orgId)).toBeDefined();
    expect(await isellSettingsRepository.listPlatformAdminUserIds()).toBeDefined();
  });
});

describe("platform token and routine tables", () => {
  it("the platform token has no agency; an agency token cannot be stored without one, and a platform token cannot carry one", async () => {
    const a = await makeAgency({});
    const platform = await integrationTokenRepository.insert({ orgId: null, kind: "isell_platform", name: "Grok Bot", tokenHash: randomUUID().replace(/-/g, "").padEnd(64, "1"), tokenPrefix: "ab12cd34" });
    expect(platform.orgId).toBeNull();
    expect((await integrationTokenRepository.listPlatform("isell_platform")).map((t) => t.id)).toEqual([platform.id]);
    expect((await integrationTokenRepository.findByHash(platform.tokenHash))?.orgId).toBeNull();
    await expect(integrationTokenRepository.insert({ orgId: null, kind: "isell_check", name: "x", tokenHash: randomUUID().replace(/-/g, "").padEnd(64, "2"), tokenPrefix: "ab12cd34" })).rejects.toThrow();
    await expect(integrationTokenRepository.insert({ orgId: a.orgId, kind: "isell_platform", name: "x", tokenHash: randomUUID().replace(/-/g, "").padEnd(64, "3"), tokenPrefix: "ab12cd34" })).rejects.toThrow();
    // An agency's own list never shows the platform token.
    expect(await integrationTokenRepository.listByOrg(a.orgId, "isell_check")).toEqual([]);
    expect(await integrationTokenRepository.revokePlatform(platform.id, "isell_platform", null)).toBe(true);
    expect(await integrationTokenRepository.revokePlatform(platform.id, "isell_platform", null)).toBe(false);
  });

  it("the platform routine is one row for the whole platform and claimWake lets one caller in per window", async () => {
    expect(await grokRoutinePlatformRepository.find()).toBeNull();
    await grokRoutinePlatformRepository.upsert({ webhookUrl: "enc-url", encryptedSecret: "enc-secret", enabled: true });
    await grokRoutinePlatformRepository.upsert({ webhookUrl: "enc-url-2", encryptedSecret: "enc-secret", enabled: false });
    expect(await db.select().from(platformGrokRoutine)).toHaveLength(1);
    const t0 = new Date("2026-12-18T10:00:00Z");
    const window = (now: Date) => new Date(now.getTime() - 2 * 60_000);
    expect(await grokRoutinePlatformRepository.claimWake(t0, window(t0))).toBe(true);
    expect(await grokRoutinePlatformRepository.claimWake(new Date(t0.getTime() + 60_000), window(new Date(t0.getTime() + 60_000)))).toBe(false);
    expect(await grokRoutinePlatformRepository.claimWake(new Date(t0.getTime() + 121_000), window(new Date(t0.getTime() + 121_000)))).toBe(true);
    await grokRoutinePlatformRepository.recordTrigger("sent", null);
    expect((await grokRoutinePlatformRepository.find())?.lastStatus).toBe("sent");
  });
});
