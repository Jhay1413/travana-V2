import { describe, it, expect, beforeEach } from "vitest";
import { db } from "../../config/database";
import { and, eq, isNull } from "drizzle-orm";
import { agentTargetTable, userOrgRoles, targetRowSettingTable, branches, shopBreakEvenTable } from "@shared/schema";
import * as targetsRepository from "./targets.repository";
import { truncateAll, makeOrg, makeBranch, makeUser, makeClient, makeTransaction, makeBooking, makeBookingUpsell, makeBranchMember } from "../../test/factories";

// DB-backed: written but only runs when the test database is available.
let org: { id: string };
let otherOrg: { id: string };
let shop: { id: string };
let otherShop: { id: string };
let foreignShop: { id: string };
let agent: { id: string };
let admin: { id: string };

beforeEach(async () => {
  await truncateAll();
  org = await makeOrg();
  otherOrg = await makeOrg();
  shop = await makeBranch(org.id, { name: "Shop" });
  otherShop = await makeBranch(org.id, { name: "Other" });
  foreignShop = await makeBranch(otherOrg.id, { name: "Foreign" });
  agent = await makeUser();
  admin = await makeUser();
});

async function seedBooking(opts: {
  branchId: string; orgId: string; userId: string; created: string; commission?: string;
  isTest?: boolean; txnActive?: boolean; bookingActive?: boolean; status?: "BOOKED" | "LOST";
}) {
  const client = await makeClient({ orgId: opts.orgId });
  const txn = await makeTransaction({
    user_id: opts.userId, org_id: opts.orgId, branch_id: opts.branchId, client_id: client.id,
    is_test: opts.isTest ?? false, is_active: opts.txnActive ?? true,
  });
  return makeBooking({
    transaction_id: txn.id,
    date_created: new Date(opts.created),
    ...(opts.commission !== undefined ? { package_commission: opts.commission } : {}),
    is_active: opts.bookingActive ?? true,
    ...(opts.status ? { booking_status: opts.status } : {}),
  });
}

describe("targetsRepository.getBookingCountsForYear", () => {
  it("counts bookings per branch / agent / London month", async () => {
    await seedBooking({ branchId: shop.id, orgId: org.id, userId: agent.id, created: "2026-03-10T12:00:00Z" });
    await seedBooking({ branchId: shop.id, orgId: org.id, userId: agent.id, created: "2026-03-20T12:00:00Z" });
    await seedBooking({ branchId: otherShop.id, orgId: org.id, userId: agent.id, created: "2026-05-01T12:00:00Z" });

    const rows = await targetsRepository.getBookingCountsForYear(org.id, 2026);
    const get = (b: string, m: number) => rows.find((r) => r.branchId === b && r.userId === agent.id && r.month === m)?.amount ?? 0;
    expect(get(shop.id, 3)).toBe(2);
    expect(get(otherShop.id, 5)).toBe(1);
  });

  it("buckets by London month: 23:30 UTC on 30 June is July (BST)", async () => {
    await seedBooking({ branchId: shop.id, orgId: org.id, userId: agent.id, created: "2026-06-30T23:30:00Z" });
    const rows = await targetsRepository.getBookingCountsForYear(org.id, 2026);
    expect(rows.find((r) => r.month === 7)?.amount).toBe(1);
    expect(rows.find((r) => r.month === 6)).toBeUndefined();
  });

  it("excludes test deals, inactive and LOST bookings; a live booking on a switched-off deal counts; ignores other years and organisations", async () => {
    await seedBooking({ branchId: shop.id, orgId: org.id, userId: agent.id, created: "2026-02-10T12:00:00Z", isTest: true });
    await seedBooking({ branchId: shop.id, orgId: org.id, userId: agent.id, created: "2026-02-10T12:00:00Z", txnActive: false, status: "BOOKED" }); // deal switched off by a lost quote: still counts
    await seedBooking({ branchId: shop.id, orgId: org.id, userId: agent.id, created: "2026-02-10T12:00:00Z", bookingActive: false });
    await seedBooking({ branchId: shop.id, orgId: org.id, userId: agent.id, created: "2026-02-10T12:00:00Z", status: "LOST" });
    await seedBooking({ branchId: shop.id, orgId: org.id, userId: agent.id, created: "2025-12-31T12:00:00Z" });
    await seedBooking({ branchId: foreignShop.id, orgId: otherOrg.id, userId: agent.id, created: "2026-02-10T12:00:00Z" });

    const rows = await targetsRepository.getBookingCountsForYear(org.id, 2026);
    expect(rows).toEqual([{ branchId: shop.id, userId: agent.id, month: 2, amount: 1 }]);
  });

  it("LOST bookings are always left out of the count; a NULL status counts as live", async () => {
    await seedBooking({ branchId: shop.id, orgId: org.id, userId: agent.id, created: "2026-02-10T12:00:00Z", status: "LOST" });
    await seedBooking({ branchId: shop.id, orgId: org.id, userId: agent.id, created: "2026-02-11T12:00:00Z", status: "BOOKED" });
    await seedBooking({ branchId: shop.id, orgId: org.id, userId: agent.id, created: "2026-02-12T12:00:00Z" });

    expect(await targetsRepository.getBookingCountsForYear(org.id, 2026)).toEqual([
      { branchId: shop.id, userId: agent.id, month: 2, amount: 2 },
    ]);
  });

  it("honours the branch filter and an empty filter returns nothing", async () => {
    await seedBooking({ branchId: shop.id, orgId: org.id, userId: agent.id, created: "2026-02-10T12:00:00Z" });
    await seedBooking({ branchId: otherShop.id, orgId: org.id, userId: agent.id, created: "2026-02-10T12:00:00Z" });
    expect(await targetsRepository.getBookingCountsForYear(org.id, 2026, { branchIds: [shop.id] })).toHaveLength(1);
    expect(await targetsRepository.getBookingCountsForYear(org.id, 2026, { branchIds: [] })).toEqual([]);
  });
});

describe("targetsRepository.getAverageBasis", () => {
  const start = new Date("2025-12-09T00:00:00Z");
  const end = new Date("2026-12-09T00:00:00Z");
  const book = (created: string, commission: string, over: Partial<Parameters<typeof seedBooking>[0]> = {}) =>
    seedBooking({ branchId: shop.id, orgId: org.id, userId: agent.id, created, commission, ...over });

  it("sums profit (package + active upsell commission) and counts bookings per branch and agent inside the window", async () => {
    const a = await book("2026-03-10T12:00:00Z", "100");
    await makeBookingUpsell({ booking_id: a.id, commission: "30", added_at: new Date("2026-04-01T12:00:00Z") });
    await book("2026-05-10T12:00:00Z", "70");
    await seedBooking({ branchId: otherShop.id, orgId: org.id, userId: agent.id, created: "2026-05-11T12:00:00Z", commission: "50" });
    const rows = await targetsRepository.getAverageBasis(org.id, start, end);
    const mine = rows.find((r) => r.branchId === shop.id && r.userId === agent.id);
    expect(mine).toEqual({ branchId: shop.id, userId: agent.id, profit: 200, bookings: 2 });
    expect(rows.find((r) => r.branchId === otherShop.id)).toEqual({ branchId: otherShop.id, userId: agent.id, profit: 50, bookings: 1 });
  });

  it("window edges: the first day is in, the day before and a future-dated booking are out", async () => {
    await book("2025-12-09T00:00:00Z", "10");
    await book("2025-12-08T23:59:00Z", "1000");
    await book("2026-12-08T23:59:00Z", "20");
    await book("2026-12-09T00:00:00Z", "2000");
    const rows = await targetsRepository.getAverageBasis(org.id, start, end);
    expect(rows).toEqual([{ branchId: shop.id, userId: agent.id, profit: 30, bookings: 2 }]);
  });

  it("leaves out LOST, test and inactive bookings and other organisations; a live booking on a switched-off deal counts", async () => {
    await book("2026-03-10T12:00:00Z", "5");
    const lost = await book("2026-03-10T12:00:00Z", "100", { status: "LOST" });
    await makeBookingUpsell({ booking_id: lost.id, commission: "40", added_at: new Date("2026-03-11T12:00:00Z") });
    await book("2026-03-10T12:00:00Z", "100", { isTest: true });
    await book("2026-03-10T12:00:00Z", "7", { txnActive: false, status: "BOOKED" }); // deal switched off by a lost quote: counts
    await book("2026-03-10T12:00:00Z", "100", { bookingActive: false });
    await seedBooking({ branchId: foreignShop.id, orgId: otherOrg.id, userId: agent.id, created: "2026-03-10T12:00:00Z", commission: "999" });
    expect(await targetsRepository.getAverageBasis(org.id, start, end)).toEqual([{ branchId: shop.id, userId: agent.id, profit: 12, bookings: 2 }]);
  });

  it("an inactive upsell adds nothing; a negative-profit booking is counted and lowers the total", async () => {
    const b = await book("2026-03-10T12:00:00Z", "100");
    await makeBookingUpsell({ booking_id: b.id, commission: "500", added_at: new Date("2026-03-11T12:00:00Z"), is_active: false });
    await book("2026-03-11T12:00:00Z", "-30");
    expect(await targetsRepository.getAverageBasis(org.id, start, end)).toEqual([{ branchId: shop.id, userId: agent.id, profit: 70, bookings: 2 }]);
  });
});

describe("targetsRepository.listSellers", () => {
  const member = (userId: string, orgRole: string, over: { branchId?: string; isActive?: boolean } = {}) =>
    makeBranchMember({ orgId: org.id, branchId: over.branchId ?? shop.id, userId, orgRole, isActive: over.isActive ?? true });

  it("lists agents and a manager who also holds the agent role; leaves out managers who cannot sell, removed members and other roles", async () => {
    const [mgrSells, mgrNo, owner, social, gone] = await Promise.all([makeUser(), makeUser(), makeUser(), makeUser(), makeUser()]);
    await member(agent.id, "agent");
    await member(mgrSells.id, "branch_manager");
    await member(mgrNo.id, "branch_manager");
    await member(owner.id, "org_admin");
    await member(social.id, "social_media_manager");
    await member(gone.id, "agent", { isActive: false });
    await db.insert(userOrgRoles).values({ userId: mgrSells.id, orgId: org.id, role: "agent" });
    const sellers = await targetsRepository.listSellers(org.id, [shop.id]);
    expect(sellers.map((s) => s.userId).sort()).toEqual([agent.id, mgrSells.id].sort());
  });

  it("a person in two shops is a seller in each; another organisation's shop is never listed", async () => {
    await member(agent.id, "agent");
    await member(agent.id, "agent", { branchId: otherShop.id });
    const sellers = await targetsRepository.listSellers(org.id, [shop.id, otherShop.id, foreignShop.id]);
    expect(sellers.map((s) => s.branchId).sort()).toEqual([shop.id, otherShop.id].sort());
    expect(await targetsRepository.listSellers(org.id, [])).toEqual([]);
  });
});

describe("shop sync in one transaction and back to automatic", () => {
  const row = (userId: string, month: number, amount: string, source: string) => ({ branchId: shop.id, userId, year: 2026, month, targetAmount: amount, source });

  it("agent rows and the shop months written in one transaction roll back together", async () => {
    await expect(
      targetsRepository.withTransaction(async (tx) => {
        await targetsRepository.upsertAgentTargetRows(tx, [{ ...row(agent.id, 1, "100", "manual"), selfAmount: null, note: null, updatedBy: admin.id, source: "manual" }]);
        await targetsRepository.upsertShopTargetMonths(tx, shop.id, 2026, [100, ...Array<number>(11).fill(0)]);
        throw new Error("boom");
      }),
    ).rejects.toThrow("boom");
    expect(await targetsRepository.getAgentTargetRowsForYear([shop.id], 2026)).toEqual([]);
    expect(await targetsRepository.getShopTargetsForYear([shop.id], 2026)).toEqual([]);
  });

  it("clearHandSetMonths turns only that person's manual months in that shop and year into auto and keeps the figures", async () => {
    const other = await makeUser();
    await db.insert(agentTargetTable).values([row(agent.id, 1, "100", "manual"), row(agent.id, 2, "200", "admin"), row(other.id, 1, "300", "manual"), { ...row(agent.id, 1, "50", "manual"), year: 2027 }]);
    await targetsRepository.clearHandSetMonths(db, shop.id, agent.id, 2026, admin.id);
    const rows = await db.select().from(agentTargetTable);
    const get = (u: string, y: number, m: number) => rows.find((r) => r.userId === u && r.year === y && r.month === m);
    expect(get(agent.id, 2026, 1)).toMatchObject({ source: "auto", targetAmount: "100.00" });
    expect(get(agent.id, 2026, 2)?.source).toBe("admin");
    expect(get(other.id, 2026, 1)?.source).toBe("manual");
    expect(get(agent.id, 2027, 1)?.source).toBe("manual");
  });
});

describe("row settings (stretch %) with a NULL user_id", () => {
  it("keeps exactly one shop row per branch + year + metric", async () => {
    const w = { branchId: shop.id, userId: null, year: 2026, metric: "profit" as const, updatedBy: admin.id };
    await targetsRepository.upsertRowSetting(db, { ...w, stretchPercent: 10 });
    await targetsRepository.upsertRowSetting(db, { ...w, stretchPercent: 25 });
    await targetsRepository.upsertRowSetting(db, { ...w, metric: "bookings", stretchPercent: 40 }); // an old row: stored but no longer read

    const stored = await db
      .select()
      .from(targetRowSettingTable)
      .where(and(eq(targetRowSettingTable.branchId, shop.id), isNull(targetRowSettingTable.userId)));
    expect(stored).toHaveLength(2);
    const read = await targetsRepository.getRowSettingsForYear([shop.id], 2026);
    expect(read.find((r) => r.metric === "profit")?.stretchPercent).toBe(25);
    expect(read.find((r) => r.metric === "bookings")).toBeUndefined();
  });

  it("keeps one row per person, separate from the shop row", async () => {
    const w = { branchId: shop.id, year: 2026, metric: "profit" as const, updatedBy: admin.id };
    await targetsRepository.upsertRowSetting(db, { ...w, userId: null, stretchPercent: 5 });
    await targetsRepository.upsertRowSetting(db, { ...w, userId: agent.id, stretchPercent: 30 });
    await targetsRepository.upsertRowSetting(db, { ...w, userId: agent.id, stretchPercent: 35 });
    const read = await targetsRepository.getRowSettingsForYear([shop.id], 2026);
    expect(read).toHaveLength(2);
    expect(read.find((r) => r.userId === agent.id)?.stretchPercent).toBe(35);
    expect(read.find((r) => r.userId === null)?.stretchPercent).toBe(5);
  });
});

describe("homeworker bonus settings", () => {
  it("upserts per branch + year, returns numbers, supports null", async () => {
    await targetsRepository.upsertBonusSetting(db, { branchId: shop.id, year: 2026, bonusAtTarget: 5, bonusAtStretch: 7.25, updatedBy: admin.id });
    expect(await targetsRepository.getBonusSettingsForYear([shop.id], 2026)).toEqual([
      { branchId: shop.id, bonusAtTarget: 5, bonusAtStretch: 7.25 },
    ]);
    await targetsRepository.upsertBonusSetting(db, { branchId: shop.id, year: 2026, bonusAtTarget: null, bonusAtStretch: 9, updatedBy: admin.id });
    expect(await targetsRepository.getBonusSettingsForYear([shop.id], 2026)).toEqual([
      { branchId: shop.id, bonusAtTarget: null, bonusAtStretch: 9 },
    ]);
    expect(await targetsRepository.getBonusSettingsForYear([shop.id], 2027)).toEqual([]);
  });
});

describe("targetsRepository.getNamesByIds", () => {
  it("resolves branch and user names in one call; empty input does no lookup", async () => {
    const names = await targetsRepository.getNamesByIds([shop.id], [agent.id]);
    expect(names.branches.get(shop.id)).toBe("Shop");
    expect(names.users.has(agent.id)).toBe(true);
    const none = await targetsRepository.getNamesByIds([], []);
    expect(none.branches.size + none.users.size).toBe(0);
  });
});

describe("targetsRepository shop break-even", () => {
  const months = (m: number, v: number) => new Array<number>(12).fill(0).map((x, i) => (i === m - 1 ? v : x));

  it("upserts months above 0 and reads them back as numbers", async () => {
    await db.transaction((tx) => targetsRepository.upsertShopBreakEvenMonths(tx, shop.id, 2026, months(3, 700), admin.id));
    const rows = await targetsRepository.getShopBreakEvenForYear([shop.id], 2026);
    expect(rows).toEqual([{ branchId: shop.id, month: 3, amount: 700 }]);
  });

  it("deletes a month saved as 0 and keeps one row per branch/year/month", async () => {
    await db.transaction((tx) => targetsRepository.upsertShopBreakEvenMonths(tx, shop.id, 2026, months(3, 700), admin.id));
    await db.transaction((tx) => targetsRepository.upsertShopBreakEvenMonths(tx, shop.id, 2026, months(3, 800), admin.id));
    expect(await targetsRepository.getShopBreakEvenForYear([shop.id], 2026)).toEqual([{ branchId: shop.id, month: 3, amount: 800 }]);
    await db.transaction((tx) => targetsRepository.upsertShopBreakEvenMonths(tx, shop.id, 2026, new Array<number>(12).fill(0), admin.id));
    expect(await targetsRepository.getShopBreakEvenForYear([shop.id], 2026)).toEqual([]);
  });

  it("is scoped to the given branches and year; no branches reads nothing", async () => {
    await db.transaction((tx) => targetsRepository.upsertShopBreakEvenMonths(tx, shop.id, 2026, months(1, 10), admin.id));
    await db.transaction((tx) => targetsRepository.upsertShopBreakEvenMonths(tx, otherShop.id, 2026, months(1, 20), admin.id));
    expect(await targetsRepository.getShopBreakEvenForYear([shop.id], 2027)).toEqual([]);
    expect((await targetsRepository.getShopBreakEvenForYear([otherShop.id], 2026)).map((r) => r.amount)).toEqual([20]);
    expect(await targetsRepository.getShopBreakEvenForYear([], 2026)).toEqual([]);
  });

  it("rows are removed when the branch is deleted (cascade)", async () => {
    await db.transaction((tx) => targetsRepository.upsertShopBreakEvenMonths(tx, shop.id, 2026, months(1, 10), admin.id));
    await db.delete(branches).where(eq(branches.id, shop.id));
    expect(await db.select().from(shopBreakEvenTable).where(eq(shopBreakEvenTable.branchId, shop.id))).toEqual([]);
  });
});

describe("pending invites on the Targets path", () => {
  const invite = async (orgRole: string) => {
    // No name on the invite: the email stands in.
    const person = await makeUser({ firstName: "", lastName: "", inviteToken: "tok", inviteTokenExpiry: new Date("2020-01-01") });
    await makeBranchMember({ orgId: org.id, branchId: shop.id, userId: person.id, orgRole, isActive: false });
    return person;
  };

  it("lists an invited agent (expired invite included) as a pending seller under their email, not an invited manager or a removed member", async () => {
    const pendingAgent = await invite("agent");
    await invite("branch_manager");
    const removed = await makeUser();
    await makeBranchMember({ orgId: org.id, branchId: shop.id, userId: removed.id, orgRole: "agent", isActive: false });

    expect(await targetsRepository.listSellers(org.id, [shop.id])).toEqual([
      { branchId: shop.id, userId: pendingAgent.id, name: pendingAgent.email, pending: true },
    ]);
    expect(await targetsRepository.userBelongsToBranch(pendingAgent.id, shop.id)).toBe(true);
    expect(await targetsRepository.userBelongsToBranch(removed.id, shop.id)).toBe(false);
    expect(await targetsRepository.getActiveBranchMemberIds(shop.id, [pendingAgent.id, removed.id])).toEqual(new Set([pendingAgent.id]));
    const members = await targetsRepository.listMembers(org.id, [shop.id]);
    expect(members.find((m) => m.userId === pendingAgent.id)).toMatchObject({ isActive: false, pending: true });
    expect(members.find((m) => m.userId === removed.id)).not.toHaveProperty("pending");
  });
});
