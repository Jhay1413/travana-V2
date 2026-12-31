import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("./targets.repository", () => ({
  withTransaction: vi.fn(),
  listBranchesByOrg: vi.fn(),
  listMembers: vi.fn(),
  getShopTargetsForYear: vi.fn(),
  getShopBreakEvenForYear: vi.fn(),
  upsertShopBreakEvenMonths: vi.fn(),
  getAgentTargetRowsForYear: vi.fn(),
  getActualsForYear: vi.fn(),
  upsertShopTargetMonths: vi.fn(),
  upsertAgentTargetMonths: vi.fn(),
  upsertAgentTargetRows: vi.fn(),
  getBookingCountsForYear: vi.fn(),
  getAverageBasis: vi.fn(),
  listSellers: vi.fn(),
  clearHandSetMonths: vi.fn(),
  lockBranchForUpdate: vi.fn(),
  getRowSettingsForYear: vi.fn(),
  upsertRowSetting: vi.fn(),
  getBonusSettingsForYear: vi.fn(),
  upsertBonusSetting: vi.fn(),
  getNamesByIds: vi.fn(),
}));
vi.mock("../organization/organization-audit.service", () => ({
  organizationAuditService: { record: vi.fn(), listTargetEntries: vi.fn() },
}));

import * as service from "./targets.service";
import * as repo from "./targets.repository";
import { organizationAuditService } from "../organization/organization-audit.service";
import type { AgentTargetRowData, GridRowInput } from "./targets.types";

const TX = { tx: true } as never;
const ACTOR = { userId: "actor1", ipAddress: null, userAgent: null, impersonating: false };
const NOW = new Date("2026-10-16T12:00:00Z");
const twelve = (v: number) => new Array<number>(12).fill(v);
const at = (month: number, v: number) => twelve(0).map((x, i) => (i === month - 1 ? v : x));

const admin = { orgRole: "org_admin", orgRoles: ["org_admin"], orgId: "o1", branchId: null, userId: "actor1" } as never;
const platformNoOrg = { orgRole: "platform_admin", orgRoles: ["platform_admin"], orgId: "", branchId: null, userId: "p1" } as never;
const manager = { orgRole: "branch_manager", orgRoles: ["branch_manager"], orgId: "o1", branchId: "s1", userId: "m1" } as never;
const agentScope = { orgRole: "agent", orgRoles: ["agent"], orgId: "o1", branchId: "s1", userId: "a1" } as never;

const shop = (id: string, name = id) => ({ id, name, branchType: "shop" as const, ownerUserId: null, ownerName: null, isActive: true });
const hw = (id: string, owner: string, ownerName = `Owner ${owner}`) => ({
  id, name: `${owner} branch`, branchType: "homeworker" as const, ownerUserId: owner, ownerName, isActive: true,
});

function agentRow(over: Partial<AgentTargetRowData> & { month: number }): AgentTargetRowData {
  return {
    branchId: "s1", userId: "a1", year: 2026, targetAmount: "0.00", source: "admin", selfAmount: null, note: null,
    updatedBy: "someone", updatedAt: null, ...over,
  };
}

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(repo.withTransaction).mockImplementation(async (fn) => fn(TX));
  vi.mocked(repo.listBranchesByOrg).mockResolvedValue([]);
  vi.mocked(repo.listMembers).mockResolvedValue([]);
  vi.mocked(repo.getShopTargetsForYear).mockResolvedValue([]);
  vi.mocked(repo.getShopBreakEvenForYear).mockResolvedValue([]);
  vi.mocked(repo.getAgentTargetRowsForYear).mockResolvedValue([]);
  vi.mocked(repo.getActualsForYear).mockResolvedValue([]);
  vi.mocked(repo.getBookingCountsForYear).mockResolvedValue([]);
  vi.mocked(repo.getAverageBasis).mockResolvedValue([]);
  // By default every active member of a shop is a seller (the seller rules have their own tests).
  vi.mocked(repo.listSellers).mockImplementation(async (_org, ids) =>
    (await repo.listMembers("o1", ids)).filter((m) => m.isActive).map((m) => ({ branchId: m.branchId, userId: m.userId, name: m.name })),
  );
  vi.mocked(repo.getRowSettingsForYear).mockResolvedValue([]);
  vi.mocked(repo.getBonusSettingsForYear).mockResolvedValue([]);
  vi.mocked(repo.getNamesByIds).mockResolvedValue({ branches: new Map(), users: new Map() });
});

describe("getTargetsGrid", () => {
  it("rejects non-admins (403) and a missing organisation (403), before any query", async () => {
    await expect(service.getTargetsGrid(manager, 2026, NOW)).rejects.toMatchObject({ statusCode: 403 });
    await expect(service.getTargetsGrid(agentScope, 2026, NOW)).rejects.toMatchObject({ statusCode: 403 });
    await expect(service.getTargetsGrid(platformNoOrg, 2026, NOW)).rejects.toMatchObject({ statusCode: 403 });
    expect(repo.listBranchesByOrg).not.toHaveBeenCalled();
  });

  it("returns London current year/month and the day-based elapsed share", async () => {
    const g = await service.getTargetsGrid(admin, 2026, new Date("2026-10-16T12:00:00Z"));
    expect(g).toMatchObject({ year: 2026, currentYear: 2026, currentMonth: 10, rows: [] });
    expect(g.monthElapsedShare).toBeCloseTo(16 / 31, 6);
    // 23:30 UTC on 30 June is 1 July in London (BST): day 1 of 31
    const bst = await service.getTargetsGrid(admin, 2026, new Date("2026-06-30T23:30:00Z"));
    expect(bst.currentMonth).toBe(7);
    expect(bst.monthElapsedShare).toBeCloseTo(1 / 31, 6);
  });

  it("orders shops, then agents (shop name, person name), then homeworkers; counts shop members", async () => {
    vi.mocked(repo.listBranchesByOrg).mockResolvedValue([shop("s2", "Zeta"), shop("s1", "Alpha"), hw("h2", "u9", "Zed"), hw("h1", "u8", "Amy")]);
    vi.mocked(repo.listMembers).mockResolvedValue([
      { branchId: "s2", userId: "b", name: "Bob", isActive: true },
      { branchId: "s1", userId: "c", name: "Cat", isActive: true },
      { branchId: "s1", userId: "a", name: "Abe", isActive: true },
    ]);
    const g = await service.getTargetsGrid(admin, 2026, NOW);
    expect(g.rows.map((r) => `${r.kind}:${r.name}`)).toEqual([
      "shop:Alpha", "shop:Zeta", "agent:Abe", "agent:Cat", "agent:Bob", "homeworker:Amy", "homeworker:Zed",
    ]);
    const alpha = g.rows[0];
    expect(alpha.memberCount).toBe(2);
    expect(g.rows[2].memberCount).toBeNull();
    expect(g.rows[0].key).toBe("shop:s1:");
    expect(g.rows[2].key).toBe("agent:s1:a");
    expect(g.rows[5].key).toBe("homeworker:h1:u8");
    expect(g.rows[0].bonus).toBeNull();
    expect(g.rows[5].bonus).toEqual({ atTarget: null, atStretch: null });
  });

  it("shop rows with no targets are included; target is null when every month is 0/unset", async () => {
    vi.mocked(repo.listBranchesByOrg).mockResolvedValue([shop("s1", "Alpha")]);
    vi.mocked(repo.getShopTargetsForYear).mockResolvedValue([{ branchId: "s1", month: 1, amount: "0.00" }]);
    const g = await service.getTargetsGrid(admin, 2026, NOW);
    expect(g.rows[0].profit).toEqual({ target: null, actual: twelve(0), stretchPercent: null });
    expect(g.rows[0].bookings).toMatchObject({ target: null, yearTarget: null, actual: twelve(0), stretchPercent: null });
  });

  it("builds targets, actuals, stretch and bonus per kind and metric", async () => {
    vi.mocked(repo.listBranchesByOrg).mockResolvedValue([shop("s1", "Alpha"), hw("h1", "hw1", "Hazel")]);
    vi.mocked(repo.listMembers).mockResolvedValue([{ branchId: "s1", userId: "a1", name: "Ann", isActive: true }]);
    vi.mocked(repo.getShopTargetsForYear).mockResolvedValue([{ branchId: "s1", month: 2, amount: "5000.00" }]);
    vi.mocked(repo.getAgentTargetRowsForYear).mockResolvedValue([
      agentRow({ month: 3, targetAmount: "1200.40" }),
      agentRow({ branchId: "h1", userId: "hw1", month: 4, targetAmount: "900.00", source: "admin", selfAmount: "700.00" }),
    ]);
    // Derived bookings targets: shop 5,000 in Feb at 100 a booking = 50; the homeworker has no bookings, so none.
    vi.mocked(repo.getAverageBasis).mockResolvedValue([
      { branchId: "s1", userId: "a1", profit: 600, bookings: 6 },
      { branchId: "s1", userId: "a2", profit: 400, bookings: 4 },
    ]);
    vi.mocked(repo.getActualsForYear).mockResolvedValue([
      { branchId: "s1", userId: "a1", month: 3, amount: 100.126 },
      { branchId: "s1", userId: "a2", month: 3, amount: 50 },
      { branchId: "h1", userId: "hw1", month: 4, amount: 10 },
    ]);
    vi.mocked(repo.getBookingCountsForYear).mockResolvedValue([
      { branchId: "s1", userId: "a1", month: 3, amount: 2 },
      { branchId: "s1", userId: "a2", month: 3, amount: 3 },
    ]);
    vi.mocked(repo.getRowSettingsForYear).mockResolvedValue([
      { branchId: "s1", userId: null, metric: "profit", stretchPercent: 15 },
      { branchId: "s1", userId: "a1", metric: "profit", stretchPercent: 30 },
    ]);
    vi.mocked(repo.getBonusSettingsForYear).mockResolvedValue([{ branchId: "h1", bonusAtTarget: 5, bonusAtStretch: 7.5 }]);

    const g = await service.getTargetsGrid(admin, 2026, NOW);
    const byKey = Object.fromEntries(g.rows.map((r) => [r.key, r]));
    const shopRow = byKey["shop:s1:"];
    expect(shopRow.profit.target).toEqual(at(2, 5000));
    expect(shopRow.profit.actual).toEqual(at(3, 150.13));
    expect(shopRow.profit.stretchPercent).toBe(15);
    expect(shopRow.bookings.target).toEqual(at(2, 50));
    expect(shopRow.bookings.yearTarget).toBe(50);
    expect(shopRow.bookings.actual).toEqual(at(3, 5));
    const agent = byKey["agent:s1:a1"];
    expect(agent.profit.target).toEqual(at(3, 1200));
    expect(agent.profit.actual).toEqual(at(3, 100.13));
    expect(agent.profit.stretchPercent).toBe(30);
    expect(agent.bookings.stretchPercent).toBeNull();
    expect(agent.bookings.actual).toEqual(at(3, 2));
    const homeworker = byKey["homeworker:h1:hw1"];
    expect(homeworker.profit.target).toEqual(at(4, 900)); // effective target, not self_amount
    expect(homeworker.bookings.target).toBeNull(); // no bookings in the last 12 months
    expect(homeworker.bonus).toEqual({ atTarget: 5, atStretch: 7.5 });
  });

  it("future year: actuals are all zero and are not queried", async () => {
    vi.mocked(repo.listBranchesByOrg).mockResolvedValue([shop("s1", "Alpha")]);
    const g = await service.getTargetsGrid(admin, 2027, NOW);
    expect(g.rows[0].profit.actual).toEqual(twelve(0));
    expect(g.rows[0].bookings.actual).toEqual(twelve(0));
    expect(repo.getActualsForYear).not.toHaveBeenCalled();
    expect(repo.getBookingCountsForYear).not.toHaveBeenCalled();
  });

  it("inactive members only appear while they hold a profit target", async () => {
    vi.mocked(repo.listBranchesByOrg).mockResolvedValue([shop("s1", "Alpha")]);
    vi.mocked(repo.listMembers).mockResolvedValue([
      { branchId: "s1", userId: "gone", name: "Gone", isActive: false },
      { branchId: "s1", userId: "kept", name: "Kept", isActive: false },
    ]);
    vi.mocked(repo.getAgentTargetRowsForYear).mockResolvedValue([agentRow({ userId: "kept", month: 1, targetAmount: "10.00" })]);
    const g = await service.getTargetsGrid(admin, 2026, NOW);
    expect(g.rows.filter((r) => r.kind === "agent").map((r) => r.name)).toEqual(["Kept"]);
  });
});

describe("saveGridRow", () => {
  const BRANCH = "s1";
  const base: GridRowInput = { year: 2026, metric: "profit", kind: "shop", branchId: BRANCH, months: at(1, 1000), stretchPercent: 25 };

  beforeEach(() => {
    vi.mocked(repo.listBranchesByOrg).mockResolvedValue([shop("s1", "Alpha"), shop("s2", "Beta"), hw("h1", "hw1", "Hazel")]);
    vi.mocked(repo.listMembers).mockResolvedValue([{ branchId: "s1", userId: "a1", name: "Ann", isActive: true }]);
  });

  it("rejects non-admins and no organisation with 403, writing nothing", async () => {
    for (const scope of [manager, agentScope, platformNoOrg]) {
      await expect(service.saveGridRow(scope, ACTOR, base, NOW)).rejects.toMatchObject({ statusCode: 403 });
    }
    expect(repo.withTransaction).not.toHaveBeenCalled();
  });

  it("profit + shop: shares the figure to the sellers, shop months follow, stretch with a NULL user, audit with metadata", async () => {
    vi.mocked(repo.getShopTargetsForYear).mockResolvedValueOnce([{ branchId: "s1", month: 1, amount: "400.00" }]);
    // What the transaction reads back after the agent writes: Ann holds the whole shop figure.
    vi.mocked(repo.getAgentTargetRowsForYear).mockResolvedValue([agentRow({ userId: "a1", month: 1, targetAmount: "1000", source: "auto" })]);
    const row = await service.saveGridRow(admin, ACTOR, base, NOW);
    expect(repo.upsertShopTargetMonths).toHaveBeenCalledWith(TX, "s1", 2026, base.months);
    expect(repo.upsertRowSetting).toHaveBeenCalledWith(TX, {
      branchId: "s1", userId: null, year: 2026, metric: "profit", stretchPercent: 25, updatedBy: "actor1",
    });
    expect(repo.upsertBonusSetting).not.toHaveBeenCalled();
    expect(organizationAuditService.record).toHaveBeenCalledTimes(1);
    expect(organizationAuditService.record).toHaveBeenCalledWith(
      expect.objectContaining({
        action: "targets.shop.set",
        orgId: "o1",
        metadata: {
          year: 2026, metric: "profit", kind: "shop", branchId: "s1", userId: null, entityName: "Alpha",
          total: 1000, previousTotal: 400, stretchPercent: 25, bonusAtTarget: null, bonusAtStretch: null,
          sellers: 1, autoSplit: 1, kept: 0,
        },
      }),
    );
    expect(row.key).toBe("shop:s1:");
  });

  it("previousTotal is null when nothing was stored", async () => {
    await service.saveGridRow(admin, ACTOR, base, NOW);
    expect(vi.mocked(organizationAuditService.record).mock.calls[0][0].metadata).toMatchObject({ previousTotal: null });
  });

  it("profit + agent: changed months are set by hand, the shop total is rewritten in the same transaction", async () => {
    vi.mocked(repo.getAgentTargetRowsForYear).mockResolvedValue([agentRow({ userId: "a1", month: 1, targetAmount: "400", source: "admin" })]);
    await service.saveGridRow(admin, ACTOR, { ...base, kind: "agent", userId: "a1", months: [400, 700, ...twelve(0).slice(2)] }, NOW);
    const [exec, writes] = vi.mocked(repo.upsertAgentTargetRows).mock.calls[0];
    expect(exec).toBe(TX);
    expect(writes).toHaveLength(12);
    expect(writes[0]).toMatchObject({ month: 1, targetAmount: "400", source: "auto" }); // unchanged old 'admin' row = automatic
    expect(writes[1]).toMatchObject({ month: 2, targetAmount: "700", source: "manual" }); // changed
    expect(writes[2]).toMatchObject({ month: 3, targetAmount: "0", source: "auto" }); // unchanged zero
    expect(repo.upsertShopTargetMonths).toHaveBeenCalledWith(TX, "s1", 2026, expect.any(Array));
    expect(repo.upsertRowSetting).toHaveBeenCalledWith(TX, expect.objectContaining({ userId: "a1", metric: "profit" }));
    expect(organizationAuditService.record).toHaveBeenCalledWith(
      expect.objectContaining({ action: "targets.agent.set", targetUserId: "a1" }),
    );
  });

  it("profit + homeworker: admin override keeping self_amount, audit targets.homeworker.override", async () => {
    vi.mocked(repo.getAgentTargetRowsForYear).mockResolvedValue([
      agentRow({ branchId: "h1", userId: "hw1", month: 1, targetAmount: "300.00", source: "self", selfAmount: "300.00", updatedBy: "hw1" }),
    ]);
    await service.saveGridRow(admin, ACTOR, { ...base, kind: "homeworker", branchId: "h1", userId: "hw1" }, NOW);
    expect(repo.getAgentTargetRowsForYear).toHaveBeenCalledWith(["h1"], 2026, "hw1", TX, true);
    const [exec, writes] = vi.mocked(repo.upsertAgentTargetRows).mock.calls[0];
    expect(exec).toBe(TX);
    expect(writes).toEqual([
      expect.objectContaining({ branchId: "h1", userId: "hw1", month: 1, targetAmount: "1000", source: "admin", selfAmount: "300.00", updatedBy: "actor1" }),
    ]);
    expect(repo.upsertAgentTargetMonths).not.toHaveBeenCalled();
    expect(organizationAuditService.record).toHaveBeenCalledWith(
      expect.objectContaining({ action: "targets.homeworker.override" }),
    );
  });

  it("a bookings save is refused (400): the bookings target is derived, nothing is written", async () => {
    for (const kind of ["shop", "agent", "homeworker"] as const) {
      const input = { ...base, metric: "bookings", kind, ...(kind === "shop" ? {} : { userId: "a1" }) } as unknown as GridRowInput;
      await expect(service.saveGridRow(admin, ACTOR, input, NOW)).rejects.toMatchObject({ statusCode: 400 });
    }
    expect(repo.withTransaction).not.toHaveBeenCalled();
    expect(organizationAuditService.record).not.toHaveBeenCalled();
  });

  it("homeworker bonus is saved with the months; other kinds never touch bonus", async () => {
    await service.saveGridRow(
      admin, ACTOR,
      { ...base, kind: "homeworker", branchId: "h1", userId: "hw1", bonusAtTarget: 5, bonusAtStretch: 8.5 },
      NOW,
    );
    expect(repo.upsertBonusSetting).toHaveBeenCalledWith(TX, {
      branchId: "h1", year: 2026, bonusAtTarget: 5, bonusAtStretch: 8.5, updatedBy: "actor1",
    });
    expect(vi.mocked(organizationAuditService.record).mock.calls[0][0].metadata).toMatchObject({ bonusAtTarget: 5, bonusAtStretch: 8.5 });
  });

  it("a bonus value left out keeps the stored one; null clears it", async () => {
    vi.mocked(repo.getBonusSettingsForYear).mockResolvedValue([{ branchId: "h1", bonusAtTarget: 4, bonusAtStretch: 6 }]);
    await service.saveGridRow(admin, ACTOR, { ...base, kind: "homeworker", branchId: "h1", userId: "hw1", bonusAtStretch: null }, NOW);
    expect(repo.upsertBonusSetting).toHaveBeenCalledWith(TX, expect.objectContaining({ bonusAtTarget: 4, bonusAtStretch: null }));
  });

  it("all-zero months are allowed and the returned row has a null target", async () => {
    const row = await service.saveGridRow(admin, ACTOR, { ...base, months: twelve(0) }, NOW);
    expect(repo.upsertShopTargetMonths).toHaveBeenCalledWith(TX, "s1", 2026, twelve(0));
    expect(row.profit.target).toBeNull();
  });

  it("returns the updated row with the saved stretch", async () => {
    vi.mocked(repo.getShopTargetsForYear).mockResolvedValue([{ branchId: "s1", month: 1, amount: "1000.00" }]);
    vi.mocked(repo.getRowSettingsForYear).mockResolvedValue([{ branchId: "s1", userId: null, metric: "profit", stretchPercent: 25 }]);
    const row = await service.saveGridRow(admin, ACTOR, base, NOW);
    expect(row.profit).toEqual({ target: at(1, 1000), actual: twelve(0), stretchPercent: 25 });
  });

  it("rejects a branch from another organisation (404) and writes nothing", async () => {
    await expect(service.saveGridRow(admin, ACTOR, { ...base, branchId: "foreign" }, NOW)).rejects.toMatchObject({ statusCode: 404 });
    expect(repo.withTransaction).not.toHaveBeenCalled();
    expect(organizationAuditService.record).not.toHaveBeenCalled();
  });

  it("rejects kind/branch mismatches (400) and userId rules", async () => {
    await expect(service.saveGridRow(admin, ACTOR, { ...base, kind: "shop", branchId: "h1" }, NOW)).rejects.toMatchObject({ statusCode: 400 });
    await expect(service.saveGridRow(admin, ACTOR, { ...base, kind: "agent", branchId: "h1", userId: "hw1" }, NOW)).rejects.toMatchObject({ statusCode: 400 });
    await expect(service.saveGridRow(admin, ACTOR, { ...base, kind: "homeworker", branchId: "s1", userId: "a1" }, NOW)).rejects.toMatchObject({ statusCode: 400 });
    await expect(service.saveGridRow(admin, ACTOR, { ...base, kind: "shop", userId: "a1" }, NOW)).rejects.toMatchObject({ statusCode: 400 });
    await expect(service.saveGridRow(admin, ACTOR, { ...base, kind: "agent" }, NOW)).rejects.toMatchObject({ statusCode: 400 });
    expect(repo.withTransaction).not.toHaveBeenCalled();
  });

  it("homeworker must own that branch (404)", async () => {
    await expect(
      service.saveGridRow(admin, ACTOR, { ...base, kind: "homeworker", branchId: "h1", userId: "someone-else" }, NOW),
    ).rejects.toMatchObject({ statusCode: 404 });
  });

  it("agent must be a member of that shop (404); inactive only while holding a target", async () => {
    vi.mocked(repo.listMembers).mockResolvedValueOnce([]);
    await expect(service.saveGridRow(admin, ACTOR, { ...base, kind: "agent", userId: "stranger" }, NOW)).rejects.toMatchObject({ statusCode: 404 });

    vi.mocked(repo.listMembers).mockResolvedValue([{ branchId: "s1", userId: "old", name: "Old", isActive: false }]);
    await expect(service.saveGridRow(admin, ACTOR, { ...base, kind: "agent", userId: "old" }, NOW)).rejects.toMatchObject({ statusCode: 404 });

    vi.mocked(repo.getAgentTargetRowsForYear).mockResolvedValue([agentRow({ userId: "old", month: 1, targetAmount: "3.00" })]);
    const row = await service.saveGridRow(admin, ACTOR, { ...base, kind: "agent", userId: "old", months: twelve(0) }, NOW);
    expect(row.key).toBe("agent:s1:old"); // still returned although saved to zero
  });

  it("rejects an inactive shop and an agent row in an inactive shop (404) before any write", async () => {
    vi.mocked(repo.listBranchesByOrg).mockResolvedValue([{ ...shop("s1", "Alpha"), isActive: false }]);
    await expect(service.saveGridRow(admin, ACTOR, base, NOW)).rejects.toMatchObject({ statusCode: 404, message: "Branch not found" });
    await expect(service.saveGridRow(admin, ACTOR, { ...base, kind: "agent", userId: "a1" }, NOW)).rejects.toMatchObject({ statusCode: 404 });
    expect(repo.withTransaction).not.toHaveBeenCalled();
    expect(repo.upsertShopTargetMonths).not.toHaveBeenCalled();
    expect(organizationAuditService.record).not.toHaveBeenCalled();
  });

  it("homeworker grid save keeps each month's existing override note", async () => {
    vi.mocked(repo.getAgentTargetRowsForYear).mockResolvedValue([
      agentRow({ branchId: "h1", userId: "hw1", month: 1, targetAmount: "300.00", source: "admin", selfAmount: "100.00", note: "Agreed in May" }),
      agentRow({ branchId: "h1", userId: "hw1", month: 2, targetAmount: "200.00", source: "admin", selfAmount: null, note: "Second note" }),
    ]);
    await service.saveGridRow(admin, ACTOR, { ...base, kind: "homeworker", branchId: "h1", userId: "hw1", months: [1000, 0, 500, ...twelve(0).slice(3)] }, NOW);
    const writes = vi.mocked(repo.upsertAgentTargetRows).mock.calls[0][1];
    const note = (m: number) => writes.find((w) => w.month === m)?.note;
    expect(note(1)).toBe("Agreed in May");
    expect(note(2)).toBe("Second note");
    expect(note(3)).toBeNull();
  });

  it("reads previousTotal and the stored bonus inside the write transaction", async () => {
    vi.mocked(repo.getAgentTargetRowsForYear).mockResolvedValue([agentRow({ branchId: "h1", userId: "hw1", month: 1, targetAmount: "50.00" })]);
    vi.mocked(repo.getBonusSettingsForYear).mockResolvedValue([{ branchId: "h1", bonusAtTarget: 4, bonusAtStretch: 6 }]);
    await service.saveGridRow(admin, ACTOR, { ...base, kind: "homeworker", branchId: "h1", userId: "hw1", bonusAtStretch: 9 }, NOW);
    expect(repo.getBonusSettingsForYear).toHaveBeenCalledWith(["h1"], 2026, TX);
    expect(repo.getAgentTargetRowsForYear).toHaveBeenCalledWith(["h1"], 2026, "hw1", TX);
    expect(vi.mocked(organizationAuditService.record).mock.calls[0][0].metadata).toMatchObject({
      previousTotal: 50, bonusAtTarget: 4, bonusAtStretch: 9,
    });
    vi.mocked(repo.getShopTargetsForYear).mockClear();
    await service.saveGridRow(admin, ACTOR, base, NOW);
    expect(vi.mocked(repo.getShopTargetsForYear).mock.calls[0]).toEqual([["s1"], 2026, TX]);
  });

  it("asks for each row setting branch once", async () => {
    vi.mocked(repo.listBranchesByOrg).mockResolvedValue([shop("s1", "Alpha"), hw("h1", "hw1")]);
    await service.getTargetsGrid(admin, 2026, NOW);
    expect(vi.mocked(repo.getRowSettingsForYear).mock.calls[0][0]).toEqual(["s1", "h1"]);
  });

  it("rolls back as a unit: a failing write skips the audit", async () => {
    vi.mocked(repo.upsertRowSetting).mockRejectedValue(new Error("boom"));
    await expect(service.saveGridRow(admin, ACTOR, base, NOW)).rejects.toThrow("boom");
    expect(organizationAuditService.record).not.toHaveBeenCalled();
  });
});

describe("getTargetsHistory", () => {
  const entry = (over: Record<string, unknown>) => ({
    id: "e1", action: "targets.shop.set", createdAt: new Date("2026-10-01T10:00:00Z"), targetUserId: null,
    metadata: {}, actorName: "Admin Al", ...over,
  });

  it("rejects non-admins and no organisation with 403", async () => {
    await expect(service.getTargetsHistory(manager, 6)).rejects.toMatchObject({ statusCode: 403 });
    await expect(service.getTargetsHistory(platformNoOrg, 6)).rejects.toMatchObject({ statusCode: 403 });
    expect(organizationAuditService.listTargetEntries).not.toHaveBeenCalled();
  });

  it("maps new-format rows directly", async () => {
    vi.mocked(organizationAuditService.listTargetEntries).mockResolvedValue([
      entry({
        action: "targets.bookings.set",
        metadata: { year: 2026, metric: "bookings", kind: "agent", entityName: "Ann", total: 120 },
      }),
    ]);
    const { items } = await service.getTargetsHistory(admin, 5);
    expect(organizationAuditService.listTargetEntries).toHaveBeenCalledWith("o1", 5);
    expect(items).toEqual([
      {
        id: "e1", at: "2026-10-01T10:00:00.000Z", actorName: "Admin Al", action: "targets.bookings.set",
        entityName: "Ann", kind: "agent", metric: "bookings", year: 2026, total: 120, sharedBetween: null,
      },
    ]);
    expect(repo.getNamesByIds).not.toHaveBeenCalled();
  });

  it("fills legacy rows: business months sum, profit default, one batched name lookup", async () => {
    const SHOP = "6f1c1e2a-8a53-4a8b-9f3e-2f4a5b6c7d8e";
    vi.mocked(organizationAuditService.listTargetEntries).mockResolvedValue([
      entry({ id: "b", action: "targets.business.set", metadata: { year: 2026, months: twelve(100) } }),
      entry({ id: "s", action: "targets.shop.set", metadata: { year: 2026, branchIds: [SHOP] } }),
      entry({ id: "s2", action: "targets.shop.set", metadata: { year: 2026, branchIds: [SHOP, "other"] } }),
      entry({ id: "a", action: "targets.agent.set", metadata: { year: 2026, agents: [{ branchId: SHOP, userId: "u1" }] } }),
      entry({ id: "h", action: "targets.homeworker.override", targetUserId: "u2", metadata: { year: 2026, months: at(3, 50) } }),
      entry({ id: "r", action: "targets.homeworker.revert", targetUserId: "u2", metadata: { year: 2026, branchId: "not-a-uuid" } }),
    ]);
    vi.mocked(repo.getNamesByIds).mockResolvedValue({
      branches: new Map([[SHOP, "Alpha"]]),
      users: new Map([["u1", "Ann Lee"], ["u2", "Hazel Hw"]]),
    });
    const { items } = await service.getTargetsHistory(admin, 10);
    expect(repo.getNamesByIds).toHaveBeenCalledTimes(1);
    expect(vi.mocked(repo.getNamesByIds).mock.calls[0][0]).toEqual([SHOP]);
    const by = Object.fromEntries(items.map((i) => [i.id, i]));
    expect(by.b).toMatchObject({ kind: "business", metric: "profit", year: 2026, total: 1200, entityName: null });
    expect(by.s).toMatchObject({ kind: "shop", entityName: "Alpha", total: null });
    expect(by.s2.entityName).toBeNull();
    expect(by.a).toMatchObject({ kind: "agent", entityName: "Ann Lee" });
    expect(by.h).toMatchObject({ kind: "homeworker", entityName: "Hazel Hw", total: 50, metric: "profit" });
    expect(by.r).toMatchObject({ kind: "homeworker", entityName: "Hazel Hw", total: null });
  });

  it("skips the name lookup when every row names itself, and tolerates junk metadata", async () => {
    vi.mocked(organizationAuditService.listTargetEntries).mockResolvedValue([
      entry({ metadata: null }),
      entry({ id: "x", action: "targets.unknown", metadata: "str" }),
    ]);
    const { items } = await service.getTargetsHistory(admin, 6);
    expect(items[0]).toMatchObject({ kind: "shop", metric: "profit", year: null, total: null });
    expect(items[1]).toMatchObject({ kind: null, metric: null });
  });
});

describe("LOST bookings are excluded from Targets results", () => {
  it("the grid asks for profit and booking-count actuals without LOST bookings", async () => {
    vi.mocked(repo.listBranchesByOrg).mockResolvedValue([shop("s1", "Alpha")]);
    await service.getTargetsGrid(admin, 2026, NOW);
    expect(repo.getActualsForYear).toHaveBeenCalledWith("o1", 2026, { excludeLost: true });
    expect(repo.getBookingCountsForYear).toHaveBeenCalledWith("o1", 2026, { excludeLost: true });
  });

  it("saving a row returns a row built from the same LOST-free actuals", async () => {
    vi.mocked(repo.listBranchesByOrg).mockResolvedValue([shop("s1", "Alpha")]);
    vi.mocked(repo.listMembers).mockResolvedValue([{ branchId: "s1", userId: "a1", name: "Ann", isActive: true }]);
    await service.saveGridRow(admin, ACTOR, { year: 2026, metric: "profit", kind: "shop", branchId: "s1", months: at(1, 10), stretchPercent: 10 }, NOW);
    expect(repo.getActualsForYear).toHaveBeenLastCalledWith("o1", 2026, { excludeLost: true });
    expect(repo.getBookingCountsForYear).toHaveBeenLastCalledWith("o1", 2026, { excludeLost: true });
  });
});

describe("homeworker override state on the grid row", () => {
  const hwRow = async (rows: AgentTargetRowData[]) => {
    vi.mocked(repo.listBranchesByOrg).mockResolvedValue([hw("h1", "hw1", "Hazel")]);
    vi.mocked(repo.getAgentTargetRowsForYear).mockResolvedValue(rows);
    const g = await service.getTargetsGrid(admin, 2026, NOW);
    return g.rows[0];
  };
  const r = (month: number, over: Partial<AgentTargetRowData>) => agentRow({ branchId: "h1", userId: "hw1", month, ...over });

  it("shop and agent rows carry no override block", async () => {
    vi.mocked(repo.listBranchesByOrg).mockResolvedValue([shop("s1", "Alpha")]);
    vi.mocked(repo.listMembers).mockResolvedValue([{ branchId: "s1", userId: "a1", name: "Ann", isActive: true }]);
    const g = await service.getTargetsGrid(admin, 2026, NOW);
    for (const row of g.rows) expect(row.profit.override).toBeUndefined();
  });

  it("a homeworker with no rows is not overridden and has no own figure", async () => {
    expect((await hwRow([])).profit.override).toEqual({ isOverridden: false, selfTotal: null, selfMonths: null, note: null });
  });

  it("reports the own figure, the override flag and the note when an override differs", async () => {
    const row = await hwRow([
      r(1, { targetAmount: "3000", source: "admin", selfAmount: "2000", note: "Agreed", updatedAt: new Date("2026-05-02T10:00:00Z") }),
      r(2, { targetAmount: "100", source: "self", selfAmount: "100" }),
    ]);
    expect(row.profit.override).toEqual({ isOverridden: true, selfTotal: 2100, selfMonths: at(1, 2000).map((v, i) => (i === 1 ? 100 : v)), note: "Agreed" });
  });

  it("an admin row equal to the own figure still counts as an override (Undo removes it and its note)", async () => {
    const row = await hwRow([r(1, { targetAmount: "2000", source: "admin", selfAmount: "2000", note: "same" })]);
    expect(row.profit.override).toMatchObject({ isOverridden: true, selfTotal: 2000, note: "same" });
  });

  it("an override on a month with no own figure differs from 0 and has no own total", async () => {
    const row = await hwRow([r(3, { targetAmount: "500", source: "admin", selfAmount: null, updatedBy: "actor1" })]);
    expect(row.profit.override).toMatchObject({ isOverridden: true, selfTotal: null, selfMonths: null });
  });

  it("a legacy row (admin, updated_by null) is the owner's own figure, never an override", async () => {
    const row = await hwRow([r(1, { targetAmount: "800", source: "admin", selfAmount: null, updatedBy: null })]);
    expect(row.profit.override).toMatchObject({ isOverridden: false, selfTotal: 800 });
  });

  it("with different notes per month, shows the most recently updated one", async () => {
    const row = await hwRow([
      r(1, { targetAmount: "300", source: "admin", selfAmount: "100", note: "Old", updatedAt: new Date("2026-03-01T00:00:00Z") }),
      r(2, { targetAmount: "300", source: "admin", selfAmount: "100", note: "New", updatedAt: new Date("2026-06-01T00:00:00Z") }),
    ]);
    expect(row.profit.override?.note).toBe("New");
  });
});

describe("saveGridRow: homeworker override note", () => {
  const hwInput: GridRowInput = { year: 2026, metric: "profit", kind: "homeworker", branchId: "h1", userId: "hw1", months: at(1, 1000), stretchPercent: 10 };
  const existing = [agentRow({ branchId: "h1", userId: "hw1", month: 1, targetAmount: "300", source: "admin", selfAmount: "100", note: "Old note" })];

  beforeEach(() => {
    vi.mocked(repo.listBranchesByOrg).mockResolvedValue([hw("h1", "hw1", "Hazel"), shop("s1", "Alpha")]);
    vi.mocked(repo.listMembers).mockResolvedValue([{ branchId: "s1", userId: "a1", name: "Ann", isActive: true }]);
    vi.mocked(repo.getAgentTargetRowsForYear).mockResolvedValue(existing);
  });

  it("saves a trimmed note on the written months and audits it", async () => {
    await service.saveGridRow(admin, ACTOR, { ...hwInput, note: "  Raised after review  " }, NOW);
    const writes = vi.mocked(repo.upsertAgentTargetRows).mock.calls[0][1];
    expect(writes).toEqual([expect.objectContaining({ month: 1, targetAmount: "1000", source: "admin", note: "Raised after review" })]);
    expect(organizationAuditService.record).toHaveBeenCalledWith(
      expect.objectContaining({ action: "targets.homeworker.override", metadata: expect.objectContaining({ note: "Raised after review" }) }),
    );
  });

  it("keeps the existing note when the request has no note, and does not audit one", async () => {
    await service.saveGridRow(admin, ACTOR, hwInput, NOW);
    expect(vi.mocked(repo.upsertAgentTargetRows).mock.calls[0][1][0].note).toBe("Old note");
    const meta = vi.mocked(organizationAuditService.record).mock.calls[0][0].metadata as Record<string, unknown>;
    expect("note" in meta).toBe(false);
  });

  it("clears the note when it is blank or null", async () => {
    await service.saveGridRow(admin, ACTOR, { ...hwInput, note: "   " }, NOW);
    expect(vi.mocked(repo.upsertAgentTargetRows).mock.calls[0][1][0].note).toBeNull();
    vi.mocked(repo.upsertAgentTargetRows).mockClear();
    await service.saveGridRow(admin, ACTOR, { ...hwInput, note: null }, NOW);
    expect(vi.mocked(repo.upsertAgentTargetRows).mock.calls[0][1][0].note).toBeNull();
  });

  const own = (month: number, v: string, over: Partial<AgentTargetRowData> = {}) =>
    agentRow({ branchId: "h1", userId: "hw1", month, targetAmount: v, source: "self", selfAmount: v, updatedBy: "hw1", ...over });
  const adm = (month: number, v: string, note: string | null, at: string, self: string | null = "400") =>
    agentRow({ branchId: "h1", userId: "hw1", month, targetAmount: v, source: "admin", selfAmount: self, note, updatedAt: new Date(at) });
  const written = () => vi.mocked(repo.upsertAgentTargetRows).mock.calls[0][1];

  it("a note-only save stores the own figures as an admin override carrying the note, and audits it", async () => {
    vi.mocked(repo.getAgentTargetRowsForYear).mockResolvedValue([own(1, "400"), own(2, "400")]);
    await service.saveGridRow(admin, ACTOR, { ...hwInput, months: [400, 400, ...twelve(0).slice(2)], note: "Checked with Hazel" }, NOW);
    expect(written()).toEqual([
      expect.objectContaining({ month: 1, targetAmount: "400", source: "admin", selfAmount: "400", note: "Checked with Hazel", updatedBy: "actor1" }),
      expect.objectContaining({ month: 2, targetAmount: "400", source: "admin", selfAmount: "400", note: "Checked with Hazel" }),
    ]);
    expect(organizationAuditService.record).toHaveBeenCalledWith(
      expect.objectContaining({ metadata: expect.objectContaining({ note: "Checked with Hazel", monthsWritten: 2 }) }),
    );
  });

  it("a note-only save with nothing to store writes nothing and does not audit a note", async () => {
    vi.mocked(repo.getAgentTargetRowsForYear).mockResolvedValue([]);
    await service.saveGridRow(admin, ACTOR, { ...hwInput, months: twelve(0), note: "Nothing here" }, NOW);
    expect(written()).toEqual([]);
    const meta = vi.mocked(organizationAuditService.record).mock.calls[0][0].metadata as Record<string, unknown>;
    expect("note" in meta).toBe(false);
    expect(meta.monthsWritten).toBe(0);
  });

  it("a note with other months changed does not convert the unchanged own months", async () => {
    vi.mocked(repo.getAgentTargetRowsForYear).mockResolvedValue([own(1, "400"), own(2, "400")]);
    await service.saveGridRow(admin, ACTOR, { ...hwInput, months: [400, 900, ...twelve(0).slice(2)], note: "Month 2 raised" }, NOW);
    expect(written()).toEqual([expect.objectContaining({ month: 2, targetAmount: "900", source: "admin", note: "Month 2 raised" })]);
  });

  it("with two different notes: a new note goes to changed months and the displayed note's months; the other note and untouched months are left alone", async () => {
    vi.mocked(repo.getAgentTargetRowsForYear).mockResolvedValue([
      adm(1, "500", "Old note A", "2026-03-01T00:00:00Z"),
      adm(2, "500", "Newer note B", "2026-06-01T00:00:00Z"),
      adm(3, "500", "Newer note B", "2026-06-01T00:00:00Z"),
    ]);
    // Month 3 changes value; months 1 and 2 stay at 500; month 5 is new.
    await service.saveGridRow(admin, ACTOR, { ...hwInput, months: [500, 500, 700, 0, 300, ...twelve(0).slice(5)], note: "Edited B" }, NOW);
    const w = written();
    expect(w.map((x) => x.month).sort()).toEqual([2, 3, 5]);
    expect(w.every((x) => x.note === "Edited B")).toBe(true);
    expect(w.find((x) => x.month === 1)).toBeUndefined(); // Old note A: untouched, not re-stamped
  });

  it("without a note, unchanged overridden months are not rewritten and changed months keep their own note", async () => {
    vi.mocked(repo.getAgentTargetRowsForYear).mockResolvedValue([
      adm(1, "500", "Note A", "2026-03-01T00:00:00Z"),
      adm(2, "500", "Note B", "2026-06-01T00:00:00Z"),
    ]);
    await service.saveGridRow(admin, ACTOR, { ...hwInput, months: [500, 800, ...twelve(0).slice(2)] }, NOW);
    expect(written()).toEqual([expect.objectContaining({ month: 2, targetAmount: "800", note: "Note B" })]);
  });

  it("clearing the note clears the displayed note's months only", async () => {
    vi.mocked(repo.getAgentTargetRowsForYear).mockResolvedValue([
      adm(1, "500", "Note A", "2026-03-01T00:00:00Z"),
      adm(2, "500", "Note B", "2026-06-01T00:00:00Z"),
    ]);
    await service.saveGridRow(admin, ACTOR, { ...hwInput, months: [500, 500, ...twelve(0).slice(2)], note: "" }, NOW);
    expect(written()).toEqual([expect.objectContaining({ month: 2, note: null })]);
  });

  it("rejects a note on a shop and an agent (400), writing nothing", async () => {
    const bad: GridRowInput[] = [
      { ...hwInput, kind: "shop", branchId: "s1", userId: undefined, note: "x" },
      { ...hwInput, kind: "agent", branchId: "s1", userId: "a1", note: "x" },
    ];
    for (const input of bad) await expect(service.saveGridRow(admin, ACTOR, input, NOW)).rejects.toMatchObject({ statusCode: 400 });
    expect(repo.withTransaction).not.toHaveBeenCalled();
  });
});

describe("bookings targets are derived from the profit target and the row's own average", () => {
  const basis = (branchId: string, userId: string, profit: number, bookings: number) => ({ branchId, userId, profit, bookings });
  const rowOf = async (key: string, year = 2026) => (await service.getTargetsGrid(admin, year, NOW)).rows.find((r) => r.key === key);

  beforeEach(() => {
    vi.mocked(repo.listBranchesByOrg).mockResolvedValue([shop("s1", "Alpha"), shop("s2", "Beta"), hw("h1", "hw1", "Hazel")]);
    vi.mocked(repo.listMembers).mockResolvedValue([
      { branchId: "s1", userId: "a1", name: "Ann", isActive: true },
      { branchId: "s1", userId: "a2", name: "Bob", isActive: true },
      { branchId: "s2", userId: "a1", name: "Ann", isActive: true },
    ]);
  });

  it("asks once for the whole grid, over the London last-12-months window ending today, for any year", async () => {
    await service.getTargetsGrid(admin, 2026, NOW);
    await service.getTargetsGrid(admin, 2027, NOW);
    expect(repo.getAverageBasis).toHaveBeenCalledTimes(2);
    const [org, start, end] = vi.mocked(repo.getAverageBasis).mock.calls[1];
    expect(org).toBe("o1");
    expect(start.toISOString()).toBe("2025-10-16T23:00:00.000Z"); // London midnight 17 Oct 2025 (BST)
    expect(end.toISOString()).toBe("2026-10-16T23:00:00.000Z"); // London midnight 17 Oct 2026 (BST)
  });

  it("monthly targets and the year are worked out separately and rounded up; 0 stays 0", async () => {
    vi.mocked(repo.getAgentTargetRowsForYear).mockResolvedValue([
      agentRow({ month: 1, targetAmount: "1000" }),
      agentRow({ month: 2, targetAmount: "0" }),
      agentRow({ month: 3, targetAmount: "1500" }),
    ]);
    vi.mocked(repo.getAverageBasis).mockResolvedValue([basis("s1", "a1", 6000, 40)]); // 150 each
    const r = await rowOf("agent:s1:a1");
    expect(r?.bookings.target).toEqual([7, 0, 10, ...twelve(0).slice(3)]);
    expect(r?.bookings.yearTarget).toBe(17); // 2,500 / 150 = 16.7, not 7 + 10
    expect(r?.bookings.average).toMatchObject({ profitPerBooking: 150, bookingsCounted: 40, profitTotal: 6000, from: "2025-10-17", to: "2026-10-16" });
  });

  it("no bookings in the last 12 months: no bookings target, but the profit target stays", async () => {
    vi.mocked(repo.getAgentTargetRowsForYear).mockResolvedValue([agentRow({ month: 1, targetAmount: "1000" })]);
    const r = await rowOf("agent:s1:a1");
    expect(r?.profit.target).toEqual(at(1, 1000));
    expect(r?.bookings).toMatchObject({ target: null, yearTarget: null, average: { profitPerBooking: null, bookingsCounted: 0 } });
  });

  it("no profit target: no bookings target even with an average", async () => {
    vi.mocked(repo.getAverageBasis).mockResolvedValue([basis("s1", "a1", 600, 6)]);
    const r = await rowOf("agent:s1:a1");
    expect(r?.bookings).toMatchObject({ target: null, yearTarget: null, average: { profitPerBooking: 100 } });
  });

  it("an average that is not above zero gives no target but reports the bookings counted", async () => {
    vi.mocked(repo.getAgentTargetRowsForYear).mockResolvedValue([agentRow({ month: 1, targetAmount: "1000" })]);
    vi.mocked(repo.getAverageBasis).mockResolvedValue([basis("s1", "a1", -30, 3)]);
    const r = await rowOf("agent:s1:a1");
    expect(r?.bookings).toMatchObject({ target: null, average: { profitPerBooking: null, bookingsCounted: 3 } });
  });

  it("an agent in two shops has a separate average for each", async () => {
    vi.mocked(repo.getAgentTargetRowsForYear).mockResolvedValue([
      agentRow({ branchId: "s1", userId: "a1", month: 1, targetAmount: "1000" }),
      agentRow({ branchId: "s2", userId: "a1", month: 1, targetAmount: "1000" }),
    ]);
    vi.mocked(repo.getAverageBasis).mockResolvedValue([basis("s1", "a1", 1000, 10), basis("s2", "a1", 500, 10)]);
    expect((await rowOf("agent:s1:a1"))?.bookings.target).toEqual(at(1, 10));
    expect((await rowOf("agent:s2:a1"))?.bookings.target).toEqual(at(1, 20));
  });

  it("a shop uses every booking made in it; an agent without bookings gets none while the shop still has a target", async () => {
    vi.mocked(repo.getShopTargetsForYear).mockResolvedValue([{ branchId: "s1", month: 1, amount: "2000" }]);
    vi.mocked(repo.getAgentTargetRowsForYear).mockResolvedValue([agentRow({ branchId: "s1", userId: "a2", month: 1, targetAmount: "500" })]);
    vi.mocked(repo.getAverageBasis).mockResolvedValue([basis("s1", "a1", 800, 8), basis("s1", "other-leaver", 200, 2)]);
    const shopRow = await rowOf("shop:s1:");
    expect(shopRow?.bookings.average).toMatchObject({ profitPerBooking: 100, bookingsCounted: 10 });
    expect(shopRow?.bookings.target).toEqual(at(1, 20));
    const bob = await rowOf("agent:s1:a2");
    expect(bob?.bookings).toMatchObject({ target: null, average: { profitPerBooking: null, bookingsCounted: 0 } });
  });

  it("a homeworker uses their whole branch", async () => {
    vi.mocked(repo.getAgentTargetRowsForYear).mockResolvedValue([agentRow({ branchId: "h1", userId: "hw1", month: 2, targetAmount: "900", source: "self", selfAmount: "900" })]);
    vi.mocked(repo.getAverageBasis).mockResolvedValue([basis("h1", "hw1", 450, 3), basis("h1", "colleague", 150, 1)]);
    const r = await rowOf("homeworker:h1:hw1");
    expect(r?.bookings.average).toMatchObject({ profitPerBooking: 150, bookingsCounted: 4 });
    expect(r?.bookings.target).toEqual(at(2, 6));
  });

  it("next year's grid uses today's average on next year's profit targets", async () => {
    vi.mocked(repo.getAgentTargetRowsForYear).mockResolvedValue([agentRow({ year: 2027, month: 4, targetAmount: "3000" })]);
    vi.mocked(repo.getAverageBasis).mockResolvedValue([basis("s1", "a1", 1000, 10)]);
    const r = await rowOf("agent:s1:a1", 2027);
    expect(r?.bookings.target).toEqual(at(4, 30));
    expect(r?.bookings.actual).toEqual(twelve(0));
  });

  it("a person with a single booking: that booking's profit is their average", async () => {
    vi.mocked(repo.getAgentTargetRowsForYear).mockResolvedValue([agentRow({ month: 1, targetAmount: "1000" })]);
    vi.mocked(repo.getAverageBasis).mockResolvedValue([basis("s1", "a1", 400, 1)]);
    expect((await rowOf("agent:s1:a1"))?.bookings.yearTarget).toBe(3);
  });

  it("no bookings stretch is read or reported any more", async () => {
    vi.mocked(repo.getRowSettingsForYear).mockResolvedValue([{ branchId: "s1", userId: null, metric: "bookings", stretchPercent: 40 }]);
    expect((await rowOf("shop:s1:"))?.bookings.stretchPercent).toBeNull();
  });
});

describe("sharing a shop target between the people who sell in it", () => {
  const MONTHS = 12;
  const person = (userId: string, name: string, branchId = "s1") => ({ branchId, userId, name, isActive: true });
  const rowFor = (userId: string, month: number, amount: string, source: AgentTargetRowData["source"]) =>
    agentRow({ branchId: "s1", userId, month, targetAmount: amount, source });
  const shopInput = (months: number[]): GridRowInput => ({ year: 2026, metric: "profit", kind: "shop", branchId: "s1", months, stretchPercent: 10 });
  const written = () => vi.mocked(repo.upsertAgentTargetRows).mock.calls[0][1];

  beforeEach(() => {
    vi.mocked(repo.listBranchesByOrg).mockResolvedValue([shop("s1", "Alpha")]);
    vi.mocked(repo.listMembers).mockResolvedValue([person("c", "Cy"), person("a", "Ann"), person("b", "Bob")]);
  });

  it("shares equally in whole pounds, leftovers to the first names, as automatic rows; the shop months follow", async () => {
    await service.saveGridRow(admin, ACTOR, shopInput([1000, ...twelve(0).slice(1)]), NOW);
    const w = written();
    expect(w).toHaveLength(3 * MONTHS);
    const jan = Object.fromEntries(w.filter((x) => x.month === 1).map((x) => [x.userId, x.targetAmount]));
    expect(jan).toEqual({ a: "334", b: "333", c: "333" });
    expect(w.every((x) => x.source === "auto" && x.updatedBy === "actor1")).toBe(true);
    expect(repo.upsertShopTargetMonths).toHaveBeenCalledTimes(1);
  });

  it("hand-set figures are kept and untouched; the rest is shared between the others", async () => {
    vi.mocked(repo.getAgentTargetRowsForYear).mockResolvedValue([rowFor("a", 1, "700", "manual")]);
    await service.saveGridRow(admin, ACTOR, shopInput([1000, ...twelve(0).slice(1)]), NOW);
    const w = written();
    expect(w.find((x) => x.userId === "a" && x.month === 1)).toBeUndefined(); // kept exactly as it is
    expect(w.filter((x) => x.month === 1).map((x) => [x.userId, x.targetAmount])).toEqual([["b", "150"], ["c", "150"]]);
    expect(organizationAuditService.record).toHaveBeenCalledWith(
      expect.objectContaining({ metadata: expect.objectContaining({ sellers: 3, autoSplit: 3, kept: 1 }) }),
    );
  });

  it("existing rows from before today (source admin) count as automatic and are reshaped", async () => {
    vi.mocked(repo.getAgentTargetRowsForYear).mockResolvedValue([rowFor("a", 1, "700", "admin")]);
    await service.saveGridRow(admin, ACTOR, shopInput([900, ...twelve(0).slice(1)]), NOW);
    expect(written().filter((x) => x.month === 1).map((x) => x.targetAmount)).toEqual(["300", "300", "300"]);
  });

  it("refuses with a plain message naming the month when hand-set figures exceed the typed figure, writing nothing", async () => {
    vi.mocked(repo.getAgentTargetRowsForYear).mockResolvedValue([rowFor("a", 3, "800", "manual"), rowFor("b", 3, "400", "manual")]);
    const err = await service.saveGridRow(admin, ACTOR, shopInput(twelve(1000)), NOW).catch((e: unknown) => e);
    expect(err).toMatchObject({ statusCode: 400 });
    const message = (err as { message: string }).message;
    expect(message).toContain("March");
    expect(message).toContain("£1,200");
    expect(message).toContain("£1,000");
    expect(repo.upsertAgentTargetRows).not.toHaveBeenCalled();
    expect(repo.upsertShopTargetMonths).not.toHaveBeenCalled();
    expect(repo.upsertRowSetting).not.toHaveBeenCalled();
    expect(organizationAuditService.record).not.toHaveBeenCalled();
  });

  it("a one-seller shop gets the whole figure", async () => {
    vi.mocked(repo.listMembers).mockResolvedValue([person("a", "Ann")]);
    await service.saveGridRow(admin, ACTOR, shopInput([1234, ...twelve(0).slice(1)]), NOW);
    expect(written().find((x) => x.month === 1)).toMatchObject({ userId: "a", targetAmount: "1234" });
  });

  it("a shop with no sellers is refused (400) before anything is written", async () => {
    vi.mocked(repo.listMembers).mockResolvedValue([]);
    await expect(service.saveGridRow(admin, ACTOR, shopInput(twelve(100)), NOW)).rejects.toMatchObject({
      statusCode: 400,
      message: "Add someone who sells to this shop before setting its target.",
    });
    expect(repo.withTransaction).not.toHaveBeenCalled();
  });

  it("when everyone is hand-set the typed figure must equal their sum (400)", async () => {
    vi.mocked(repo.getAgentTargetRowsForYear).mockResolvedValue([rowFor("a", 1, "100", "manual"), rowFor("b", 1, "100", "manual"), rowFor("c", 1, "100", "manual")]);
    await expect(service.saveGridRow(admin, ACTOR, shopInput([500, ...twelve(0).slice(1)]), NOW)).rejects.toMatchObject({ statusCode: 400, message: expect.stringContaining("everyone who sells in this shop is set by hand") });
    expect(repo.upsertAgentTargetRows).not.toHaveBeenCalled();
    await expect(service.saveGridRow(admin, ACTOR, shopInput([300, ...twelve(0).slice(1)]), NOW)).resolves.toBeDefined();
  });
});

describe("shop agent rows and the grid", () => {
  beforeEach(() => {
    vi.mocked(repo.listBranchesByOrg).mockResolvedValue([shop("s1", "Alpha")]);
  });

  it("lists exactly the sellers plus anyone still holding a target; a manager who cannot sell is not listed", async () => {
    vi.mocked(repo.listMembers).mockResolvedValue([
      { branchId: "s1", userId: "a", name: "Ann", isActive: true },
      { branchId: "s1", userId: "m", name: "Max", isActive: true }, // manager who cannot sell
      { branchId: "s1", userId: "l", name: "Leo", isActive: false }, // left, still holds a target
      { branchId: "s1", userId: "x", name: "Xan", isActive: false }, // left, no target
    ]);
    vi.mocked(repo.listSellers).mockResolvedValue([{ branchId: "s1", userId: "a", name: "Ann" }]);
    vi.mocked(repo.getAgentTargetRowsForYear).mockResolvedValue([agentRow({ userId: "l", month: 1, targetAmount: "50" })]);
    const g = await service.getTargetsGrid(admin, 2026, NOW);
    expect(g.rows.filter((r) => r.kind === "agent").map((r) => r.name)).toEqual(["Ann", "Leo"]);
    expect(g.rows[0].sellers).toEqual([{ userId: "a", name: "Ann" }]);
  });

  it("agent rows report the months set by hand", async () => {
    vi.mocked(repo.listMembers).mockResolvedValue([{ branchId: "s1", userId: "a", name: "Ann", isActive: true }]);
    vi.mocked(repo.getAgentTargetRowsForYear).mockResolvedValue([
      agentRow({ userId: "a", month: 5, targetAmount: "10", source: "manual" }),
      agentRow({ userId: "a", month: 2, targetAmount: "10", source: "manual" }),
      agentRow({ userId: "a", month: 3, targetAmount: "10", source: "admin" }),
    ]);
    const g = await service.getTargetsGrid(admin, 2026, NOW);
    expect(g.rows.find((r) => r.kind === "agent")?.profit.handSetMonths).toEqual([2, 5]);
  });

  it("a person in two shops is a seller in each", async () => {
    vi.mocked(repo.listBranchesByOrg).mockResolvedValue([shop("s1", "Alpha"), shop("s2", "Beta")]);
    vi.mocked(repo.listMembers).mockResolvedValue([
      { branchId: "s1", userId: "a", name: "Ann", isActive: true },
      { branchId: "s2", userId: "a", name: "Ann", isActive: true },
    ]);
    const g = await service.getTargetsGrid(admin, 2026, NOW);
    expect(g.rows.filter((r) => r.kind === "agent").map((r) => r.key)).toEqual(["agent:s1:a", "agent:s2:a"]);
    expect(g.rows.filter((r) => r.kind === "shop").every((r) => r.sellers?.length === 1)).toBe(true);
  });
});

describe("back to automatic", () => {
  beforeEach(() => {
    vi.mocked(repo.listBranchesByOrg).mockResolvedValue([shop("s1", "Alpha")]);
    vi.mocked(repo.listMembers).mockResolvedValue([{ branchId: "s1", userId: "a", name: "Ann", isActive: true }]);
  });

  it("clears the hand-set marks for that person, shop and year in one transaction and audits it", async () => {
    const row = await service.clearHandSet(admin, ACTOR, "a", { year: 2026, branchId: "s1" }, NOW);
    expect(repo.clearHandSetMonths).toHaveBeenCalledWith(TX, "s1", "a", 2026, "actor1");
    expect(row.key).toBe("agent:s1:a");
    expect(organizationAuditService.record).toHaveBeenCalledWith(
      expect.objectContaining({ action: "targets.agent.set", metadata: expect.objectContaining({ backToAutomatic: true, entityName: "Ann" }) }),
    );
  });

  it("is admin only and refuses a person who is not in that shop (404)", async () => {
    await expect(service.clearHandSet(manager, ACTOR, "a", { year: 2026, branchId: "s1" }, NOW)).rejects.toMatchObject({ statusCode: 403 });
    vi.mocked(repo.listMembers).mockResolvedValue([]);
    await expect(service.clearHandSet(admin, ACTOR, "ghost", { year: 2026, branchId: "s1" }, NOW)).rejects.toMatchObject({ statusCode: 404 });
    expect(repo.clearHandSetMonths).not.toHaveBeenCalled();
  });
});

describe("the shop total always equals every agent row shown under the shop", () => {
  const person = (userId: string, name: string) => ({ branchId: "s1", userId, name, isActive: true });
  const rowFor = (userId: string, month: number, amount: string, source: AgentTargetRowData["source"]) =>
    agentRow({ branchId: "s1", userId, month, targetAmount: amount, source });
  const shopInput = (months: number[]): GridRowInput => ({ year: 2026, metric: "profit", kind: "shop", branchId: "s1", months, stretchPercent: 10 });

  beforeEach(() => {
    vi.mocked(repo.listBranchesByOrg).mockResolvedValue([shop("s1", "Alpha")]);
    vi.mocked(repo.listMembers).mockResolvedValue([person("a", "Ann"), person("b", "Bob")]);
  });

  it("someone who no longer sells but holds a target is kept; the sellers share only the rest", async () => {
    vi.mocked(repo.getAgentTargetRowsForYear).mockResolvedValue([rowFor("gone", 1, "200", "admin")]);
    await service.saveGridRow(admin, ACTOR, shopInput([1000, ...twelve(0).slice(1)]), NOW);
    const w = vi.mocked(repo.upsertAgentTargetRows).mock.calls[0][1];
    expect(w.filter((x) => x.month === 1).map((x) => [x.userId, x.targetAmount])).toEqual([["a", "400"], ["b", "400"]]);
    expect(w.find((x) => x.userId === "gone")).toBeUndefined(); // untouched
  });

  it("the refusal counts what is kept for people who no longer sell here", async () => {
    vi.mocked(repo.getAgentTargetRowsForYear).mockResolvedValue([rowFor("gone", 2, "900", "admin")]);
    await expect(service.saveGridRow(admin, ACTOR, shopInput(twelve(500)), NOW)).rejects.toMatchObject({
      statusCode: 400,
      message: expect.stringContaining("£900"),
    });
  });

  it("an agent save rewrites the shop as the sum of EVERY agent row, not only current sellers", async () => {
    vi.mocked(repo.getAgentTargetRowsForYear).mockResolvedValue([rowFor("a", 1, "100", "auto"), rowFor("gone", 1, "50", "admin"), rowFor("mgr", 1, "25", "admin")]);
    await service.saveGridRow(admin, ACTOR, { ...shopInput(twelve(0)), kind: "agent", userId: "a", months: [100, ...twelve(0).slice(1)] }, NOW);
    expect(vi.mocked(repo.upsertShopTargetMonths).mock.calls[0][3][0]).toBe(175);
  });

  it("every shop or agent write takes the branch lock before anything is written", async () => {
    await service.saveGridRow(admin, ACTOR, shopInput(twelve(100)), NOW);
    const lock = vi.mocked(repo.lockBranchForUpdate).mock.invocationCallOrder[0];
    expect(vi.mocked(repo.lockBranchForUpdate)).toHaveBeenCalledWith(TX, "s1");
    expect(lock).toBeLessThan(vi.mocked(repo.upsertAgentTargetRows).mock.invocationCallOrder[0]);
    vi.mocked(repo.lockBranchForUpdate).mockClear();
    await service.saveGridRow(admin, ACTOR, { ...shopInput(twelve(100)), kind: "agent", userId: "a" }, NOW);
    expect(repo.lockBranchForUpdate).toHaveBeenCalledWith(TX, "s1");
  });

  it("a homeworker save does not need the shop lock", async () => {
    vi.mocked(repo.listBranchesByOrg).mockResolvedValue([hw("h1", "hw1", "Hazel")]);
    await service.saveGridRow(admin, ACTOR, { ...shopInput(twelve(100)), kind: "homeworker", branchId: "h1", userId: "hw1" }, NOW);
    expect(repo.lockBranchForUpdate).not.toHaveBeenCalled();
  });
});

describe("back to automatic re-shares the shop immediately", () => {
  beforeEach(() => {
    vi.mocked(repo.listBranchesByOrg).mockResolvedValue([shop("s1", "Alpha")]);
    vi.mocked(repo.listMembers).mockResolvedValue([
      { branchId: "s1", userId: "a", name: "Ann", isActive: true },
      { branchId: "s1", userId: "b", name: "Bob", isActive: true },
    ]);
  });

  it("clears the mark then shares the same total again in the same transaction (kept hand-set people stay)", async () => {
    // January: Ann 700 (now automatic after the clear), Bob 300 by hand: the shop total is 1,000 and stays 1,000.
    vi.mocked(repo.getAgentTargetRowsForYear).mockResolvedValue([
      agentRow({ branchId: "s1", userId: "a", month: 1, targetAmount: "700", source: "auto" }),
      agentRow({ branchId: "s1", userId: "b", month: 1, targetAmount: "300", source: "manual" }),
    ]);
    await service.clearHandSet(admin, ACTOR, "a", { year: 2026, branchId: "s1" }, NOW);
    const order = [repo.lockBranchForUpdate, repo.clearHandSetMonths, repo.upsertAgentTargetRows, repo.upsertShopTargetMonths].map((f) => vi.mocked(f).mock.invocationCallOrder[0]);
    expect([...order].sort((x, y) => x - y)).toEqual(order);
    const w = vi.mocked(repo.upsertAgentTargetRows).mock.calls[0][1];
    expect(w.find((x) => x.month === 1)).toMatchObject({ userId: "a", targetAmount: "700", source: "auto" }); // Bob keeps 300, Ann gets the other 700
    expect(w.find((x) => x.userId === "b" && x.month === 1)).toBeUndefined();
    expect(organizationAuditService.record).toHaveBeenCalledWith(expect.objectContaining({ metadata: expect.objectContaining({ backToAutomatic: true, resharedBetween: 2 }) }));
  });
});

describe("break-even per shop per month", () => {
  const base: GridRowInput = { year: 2026, metric: "profit", kind: "shop", branchId: "s1", months: at(1, 1000), stretchPercent: 25 };
  const beAudits = () => vi.mocked(organizationAuditService.record).mock.calls.filter((c) => c[0].action === "targets.breakeven.set");
  const targetAudits = () => vi.mocked(organizationAuditService.record).mock.calls.filter((c) => c[0].action === "targets.shop.set");

  beforeEach(() => {
    vi.mocked(repo.listBranchesByOrg).mockResolvedValue([shop("s1", "Alpha"), shop("s2", "Beta"), hw("h1", "hw1", "Hazel"), { ...shop("s3", "Closed"), isActive: false }]);
    vi.mocked(repo.listMembers).mockResolvedValue([{ branchId: "s1", userId: "a1", name: "Ann", isActive: true }]);
  });

  it("saves inside the transaction under the branch lock", async () => {
    await service.saveGridRow(admin, ACTOR, { ...base, breakEven: at(3, 700) }, NOW);
    expect(repo.upsertShopBreakEvenMonths).toHaveBeenCalledWith(TX, "s1", 2026, at(3, 700), "actor1");
    expect(repo.getShopBreakEvenForYear).toHaveBeenCalledWith(["s1"], 2026, TX);
    expect(vi.mocked(repo.lockBranchForUpdate).mock.invocationCallOrder[0]).toBeLessThan(
      vi.mocked(repo.upsertShopBreakEvenMonths).mock.invocationCallOrder[0],
    );
  });

  it("an all-zero break-even is passed through (the repository deletes the 0 months)", async () => {
    await service.saveGridRow(admin, ACTOR, { ...base, breakEven: twelve(0) }, NOW);
    expect(repo.upsertShopBreakEvenMonths).toHaveBeenCalledWith(TX, "s1", 2026, twelve(0), "actor1");
  });

  it("omitted breakEven touches nothing and writes no break-even audit", async () => {
    await service.saveGridRow(admin, ACTOR, base, NOW);
    expect(repo.upsertShopBreakEvenMonths).not.toHaveBeenCalled();
    expect(beAudits()).toHaveLength(0);
    expect(targetAudits()).toHaveLength(1);
  });

  it("refuses agent and homeworker rows (400) and writes nothing", async () => {
    await expect(service.saveGridRow(admin, ACTOR, { ...base, kind: "agent", userId: "a1", breakEven: twelve(1) }, NOW)).rejects.toMatchObject({ statusCode: 400 });
    await expect(service.saveGridRow(admin, ACTOR, { ...base, kind: "homeworker", branchId: "h1", userId: "hw1", breakEven: twelve(1) }, NOW)).rejects.toMatchObject({ statusCode: 400 });
    expect(repo.withTransaction).not.toHaveBeenCalled();
    expect(repo.upsertShopBreakEvenMonths).not.toHaveBeenCalled();
  });

  it("another organisation's shop and an inactive shop are still 404", async () => {
    await expect(service.saveGridRow(admin, ACTOR, { ...base, branchId: "other", breakEven: twelve(1) }, NOW)).rejects.toMatchObject({ statusCode: 404 });
    await expect(service.saveGridRow(admin, ACTOR, { ...base, branchId: "s3", breakEven: twelve(1) }, NOW)).rejects.toMatchObject({ statusCode: 404 });
    expect(repo.upsertShopBreakEvenMonths).not.toHaveBeenCalled();
  });

  it("audits only when the months changed, with the agreed metadata", async () => {
    vi.mocked(repo.getShopBreakEvenForYear).mockResolvedValue([{ branchId: "s1", month: 3, amount: 500 }]);
    await service.saveGridRow(admin, ACTOR, { ...base, breakEven: at(3, 700) }, NOW);
    expect(beAudits()).toHaveLength(1);
    expect(beAudits()[0][0]).toMatchObject({
      orgId: "o1",
      metadata: { year: 2026, kind: "shop", metric: "profit", branchId: "s1", entityName: "Alpha", total: 700, previousTotal: 500 },
    });
  });

  it("previousTotal is null when nothing was stored", async () => {
    await service.saveGridRow(admin, ACTOR, { ...base, breakEven: at(3, 700) }, NOW);
    expect(beAudits()[0][0].metadata).toMatchObject({ total: 700, previousTotal: null });
  });

  it("an unchanged break-even writes no break-even audit", async () => {
    vi.mocked(repo.getShopBreakEvenForYear).mockResolvedValue([{ branchId: "s1", month: 3, amount: 700 }]);
    await service.saveGridRow(admin, ACTOR, { ...base, breakEven: at(3, 700) }, NOW);
    expect(beAudits()).toHaveLength(0);
  });

  it("a break-even change with the target and stretch unchanged writes no target-set entry", async () => {
    vi.mocked(repo.getShopTargetsForYear).mockResolvedValue([{ branchId: "s1", month: 1, amount: "1000.00" }]);
    vi.mocked(repo.getRowSettingsForYear).mockResolvedValue([{ branchId: "s1", userId: null, metric: "profit", stretchPercent: 25 }]);
    await service.saveGridRow(admin, ACTOR, { ...base, breakEven: at(3, 700) }, NOW);
    expect(beAudits()).toHaveLength(1);
    expect(targetAudits()).toHaveLength(0);
  });

  it("a target change alongside an unchanged break-even writes only the target entry", async () => {
    vi.mocked(repo.getShopBreakEvenForYear).mockResolvedValue([{ branchId: "s1", month: 3, amount: 700 }]);
    vi.mocked(repo.getShopTargetsForYear).mockResolvedValue([{ branchId: "s1", month: 1, amount: "400.00" }]);
    await service.saveGridRow(admin, ACTOR, { ...base, breakEven: at(3, 700) }, NOW);
    expect(beAudits()).toHaveLength(0);
    expect(targetAudits()).toHaveLength(1);
  });

  describe("break-even only (target part unchanged)", () => {
    const only: GridRowInput = { ...base, months: twelve(0), stretchPercent: 10, breakEven: at(3, 700) };
    const noTargetWrites = () => {
      expect(repo.upsertShopTargetMonths).not.toHaveBeenCalled();
      expect(repo.upsertAgentTargetRows).not.toHaveBeenCalled();
      expect(repo.upsertRowSetting).not.toHaveBeenCalled();
    };

    it("first-ever save (nothing stored, default stretch): one break-even audit and no target writes", async () => {
      await service.saveGridRow(admin, ACTOR, only, NOW);
      expect(repo.upsertShopBreakEvenMonths).toHaveBeenCalledWith(TX, "s1", 2026, at(3, 700), "actor1");
      expect(vi.mocked(organizationAuditService.record)).toHaveBeenCalledTimes(1);
      expect(beAudits()).toHaveLength(1);
      noTargetWrites();
    });

    it("succeeds for a shop with no sellers", async () => {
      vi.mocked(repo.listMembers).mockResolvedValue([]);
      const row = await service.saveGridRow(admin, ACTOR, only, NOW);
      expect(row.key).toBe("shop:s1:");
      expect(repo.upsertShopBreakEvenMonths).toHaveBeenCalled();
      noTargetWrites();
    });

    it("succeeds when hand-set agent figures exceed the shop figure, without touching agent rows", async () => {
      vi.mocked(repo.getAgentTargetRowsForYear).mockResolvedValue([agentRow({ userId: "a1", month: 1, targetAmount: "9000", source: "manual" })]);
      await service.saveGridRow(admin, ACTOR, only, NOW);
      expect(repo.upsertShopBreakEvenMonths).toHaveBeenCalled();
      noTargetWrites();
    });

    it("never shares, even when the seller list changed since the last save", async () => {
      vi.mocked(repo.getShopTargetsForYear).mockResolvedValue([{ branchId: "s1", month: 1, amount: "1000.00" }]);
      vi.mocked(repo.getRowSettingsForYear).mockResolvedValue([{ branchId: "s1", userId: null, metric: "profit", stretchPercent: 25 }]);
      vi.mocked(repo.listMembers).mockResolvedValue([
        { branchId: "s1", userId: "a1", name: "Ann", isActive: true },
        { branchId: "s1", userId: "a2", name: "New", isActive: true },
      ]);
      await service.saveGridRow(admin, ACTOR, { ...base, breakEven: at(3, 700) }, NOW);
      expect(repo.listSellers).toHaveBeenCalledTimes(1); // only the final grid rebuild, not a share
      noTargetWrites();
      expect(targetAudits()).toHaveLength(0);
    });

    it("nothing changed at all: no audit and no writes besides the (idempotent) break-even upsert", async () => {
      vi.mocked(repo.getShopBreakEvenForYear).mockResolvedValue([{ branchId: "s1", month: 3, amount: 700 }]);
      await service.saveGridRow(admin, ACTOR, only, NOW);
      expect(organizationAuditService.record).not.toHaveBeenCalled();
      noTargetWrites();
    });
  });

  describe("target changed together with break-even", () => {
    it("both audits and the share run when both changed", async () => {
      await service.saveGridRow(admin, ACTOR, { ...base, breakEven: at(3, 700) }, NOW);
      expect(repo.upsertShopTargetMonths).toHaveBeenCalled();
      expect(beAudits()).toHaveLength(1);
      expect(targetAudits()).toHaveLength(1);
    });
    it("only the target audit when break-even is present but unchanged", async () => {
      vi.mocked(repo.getShopBreakEvenForYear).mockResolvedValue([{ branchId: "s1", month: 3, amount: 700 }]);
      await service.saveGridRow(admin, ACTOR, { ...base, breakEven: at(3, 700) }, NOW);
      expect(repo.upsertShopTargetMonths).toHaveBeenCalled();
      expect(beAudits()).toHaveLength(0);
      expect(targetAudits()).toHaveLength(1);
    });
    it("a shop with no sellers is still refused (400) when the target changed", async () => {
      vi.mocked(repo.listMembers).mockResolvedValue([]);
      await expect(service.saveGridRow(admin, ACTOR, { ...base, breakEven: at(3, 700) }, NOW)).rejects.toMatchObject({ statusCode: 400 });
      expect(repo.upsertShopBreakEvenMonths).not.toHaveBeenCalled();
    });
  });

  it("a save without breakEven always writes the target audit, even when nothing changed", async () => {
    vi.mocked(repo.getShopTargetsForYear).mockResolvedValue([{ branchId: "s1", month: 1, amount: "1000.00" }]);
    vi.mocked(repo.getRowSettingsForYear).mockResolvedValue([{ branchId: "s1", userId: null, metric: "profit", stretchPercent: 25 }]);
    await service.saveGridRow(admin, ACTOR, base, NOW);
    expect(repo.upsertShopTargetMonths).toHaveBeenCalled();
    expect(repo.upsertRowSetting).toHaveBeenCalled();
    expect(targetAudits()).toHaveLength(1);
    expect(beAudits()).toHaveLength(0);
  });

  it("buildGridRows returns breakEven on shop rows: months, null when none, and none on other kinds", async () => {
    vi.mocked(repo.getShopBreakEvenForYear).mockResolvedValue([{ branchId: "s1", month: 3, amount: 700 }]);
    const g = await service.getTargetsGrid(admin, 2026, NOW);
    expect(g.rows.find((r) => r.key === "shop:s1:")?.breakEven).toEqual(at(3, 700));
    expect(g.rows.find((r) => r.key === "shop:s2:")?.breakEven).toBeNull();
    expect(g.rows.find((r) => r.kind === "homeworker")?.breakEven).toBeUndefined();
    expect(repo.getShopBreakEvenForYear).toHaveBeenCalledWith(["s1", "s2"], 2026);
  });

  it("history maps the break-even action to the shop kind", async () => {
    vi.mocked(organizationAuditService.listTargetEntries).mockResolvedValue([
      { id: "e1", action: "targets.breakeven.set", createdAt: new Date("2026-10-01T10:00:00Z"), targetUserId: null, actorName: "Al",
        metadata: { year: 2026, kind: "shop", metric: "profit", entityName: "Alpha", total: 700 } },
    ] as never);
    const { items } = await service.getTargetsHistory(admin, 5);
    expect(items[0]).toMatchObject({ action: "targets.breakeven.set", kind: "shop", metric: "profit", entityName: "Alpha", total: 700 });
  });
});

describe("invited people who haven't accepted yet", () => {
  const invited = { branchId: "s1", userId: "p1", name: "new@agency.test", isActive: false, pending: true as const };
  const seller = { branchId: "s1", userId: "p1", name: "new@agency.test", pending: true as const };

  beforeEach(() => {
    vi.mocked(repo.listBranchesByOrg).mockResolvedValue([shop("s1", "Alpha")]);
    vi.mocked(repo.listMembers).mockResolvedValue([invited]);
    vi.mocked(repo.listSellers).mockResolvedValue([seller]);
  });

  it("lists a pending seller with no target, flagged, and counted in the shop", async () => {
    const g = await service.getTargetsGrid(admin, 2026, NOW);
    expect(g.rows.find((r) => r.kind === "agent")).toMatchObject({ key: "agent:s1:p1", name: "new@agency.test", pending: true });
    expect(g.rows[0]).toMatchObject({ kind: "shop", memberCount: 1, sellers: [{ userId: "p1", name: "new@agency.test", pending: true }] });
  });

  it("leaves out a pending person who doesn't sell, and a removed member", async () => {
    vi.mocked(repo.listMembers).mockResolvedValue([invited, { branchId: "s1", userId: "gone", name: "Gone", isActive: false }]);
    vi.mocked(repo.listSellers).mockResolvedValue([]);
    const g = await service.getTargetsGrid(admin, 2026, NOW);
    expect(g.rows.map((r) => r.kind)).toEqual(["shop"]);
  });

  it("saves a pending agent with no existing target and returns the row", async () => {
    const row = await service.saveGridRow(admin, ACTOR, { year: 2026, metric: "profit", kind: "agent", branchId: "s1", userId: "p1", months: twelve(100), stretchPercent: 10 }, NOW);
    expect(row).toMatchObject({ key: "agent:s1:p1", pending: true });
    expect(repo.upsertAgentTargetRows).toHaveBeenCalled();
  });

  it("shares a shop target with a pending agent like any other seller", async () => {
    await service.saveGridRow(admin, ACTOR, { year: 2026, metric: "profit", kind: "shop", branchId: "s1", months: twelve(500), stretchPercent: 10 }, NOW);
    const writes = vi.mocked(repo.upsertAgentTargetRows).mock.calls[0][1];
    expect(writes).toHaveLength(12);
    expect(writes[0]).toMatchObject({ userId: "p1", targetAmount: "500", source: "auto" });
  });

  it("the shop manager's year view lists them, not as deactivated", async () => {
    const year = await service.getTargetsYear(manager, 2026, NOW);
    expect(year.agents).toHaveLength(1);
    expect(year.agents[0]).toMatchObject({ userId: "p1" });
    expect(year.agents[0]).not.toHaveProperty("inactive");
  });

  it("flags a pending homeworker on their row", async () => {
    vi.mocked(repo.listBranchesByOrg).mockResolvedValue([hw("h1", "u8", "Amy")]);
    vi.mocked(repo.listMembers).mockResolvedValue([{ branchId: "h1", userId: "u8", name: "Amy", isActive: false, pending: true }]);
    vi.mocked(repo.listSellers).mockResolvedValue([]);
    const g = await service.getTargetsGrid(admin, 2026, NOW);
    expect(g.rows).toHaveLength(1);
    expect(g.rows[0]).toMatchObject({ kind: "homeworker", name: "Amy", pending: true });
  });
});
