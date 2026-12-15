import { describe, it, expect, vi, beforeEach } from "vitest";
import { EMPTY_TRIP_FILTERS, TRIP_LIMITS, type TripFilters } from "@shared/trip-explorer/trip-explorer.contract";

vi.mock("./trip-explorer.repository", () => ({
  tripExplorerRepository: {
    findRows: vi.fn(), findPage: vi.fn(), findNonDealUserIds: vi.fn(), totals: vi.fn(), summary: vi.fn(), board: vi.fn(), calendar: vi.fn(), destinations: vi.fn(),
    listViews: vi.fn(), countViews: vi.fn(), createView: vi.fn(), deleteView: vi.fn(),
  },
}));
vi.mock("../activity-log/activity-log.service", () => ({ activityLogService: { recordEntity: vi.fn() } }));
vi.mock("../opportunities/opportunities.service", () => ({ opportunitiesService: { getAgents: vi.fn() } }));
vi.mock("../transaction/transaction.service", () => ({ transactionService: { updateTransaction: vi.fn() } }));

import { tripExplorerService as svc, REASSIGN_ROLES } from "./trip-explorer.service";
import { tripExplorerRepository as repo } from "./trip-explorer.repository";
import { activityLogService } from "../activity-log/activity-log.service";
import { opportunitiesService } from "../opportunities/opportunities.service";
import { transactionService } from "../transaction/transaction.service";
import { AppError } from "../../utils/error-handler";
import type { Scope } from "../../utils/scope";
import type { TripRowRaw, TripSummaryRaw } from "./trip-explorer.types";

const NOW = new Date("2026-12-11T10:00:00Z");
const scopeOf = (over: Partial<Scope> = {}): Scope => ({
  orgId: "org1", branchId: "b1", orgRole: "org_admin", orgRoles: ["org_admin"], userId: "u1", branchType: "shop", ownsHomeworkerBranch: false, ...over,
});
const rawRow = (over: Partial<TripRowRaw> = {}): TripRowRaw => ({
  id: "quote:1", kind: "quote", entityId: "1", transactionId: "t1", clientId: "c1", clientName: "Ann Smith", title: "Spain", reference: null,
  destination: "Spain", status: "quote:quoted", travelDate: "2027-02-10", nights: 7, adults: 2, children: 0, infants: 0, guests: 2, price: 1000,
  profit: 100, createdAt: new Date("2026-12-01T09:00:00Z"), agentId: "u1", agentName: "Sam", source: "SHOP", ...over,
});
const t = (count: number, price = 0, profit = 0, guests = 0, pricedCount = count) => ({ count, price, profit, guests, pricedCount });
const filters = (over: Partial<TripFilters> = {}): TripFilters => ({ ...EMPTY_TRIP_FILTERS, ...over });

beforeEach(() => vi.resetAllMocks());

describe("getItems", () => {
  it("pages with offset/limit, orders as asked, and returns the total of the whole filtered set", async () => {
    vi.mocked(repo.findPage).mockResolvedValue({ rows: [rawRow()], total: 41 });
    const res = await svc.getItems(scopeOf(), { filters: filters({ travel: "next30" }), sort: "price", dir: "desc", groupBy: "agent", page: 3, pageSize: 15 }, NOW);
    expect(res).toMatchObject({ total: 41, page: 3, pageSize: 15 });
    expect(res.items[0]).toMatchObject({ id: "quote:1", createdAt: "2026-12-01T09:00:00.000Z" });
    const [, query, order, page] = vi.mocked(repo.findPage).mock.calls[0]!;
    expect(order).toEqual({ sort: "price", dir: "desc", groupBy: "agent" });
    expect(page).toEqual({ offset: 30, limit: 15 });
    expect(query.bounds).toMatchObject({ travelFrom: "2026-12-11", travelTo: "2027-01-09" });
    // the total rides on the rows' own query: no second count
    expect(repo.totals).not.toHaveBeenCalled();
  });

  it("an empty page past the end still reports the real total (one count query)", async () => {
    vi.mocked(repo.findPage).mockResolvedValue({ rows: [], total: null });
    vi.mocked(repo.totals).mockResolvedValue(t(16));
    const res = await svc.getItems(scopeOf(), { filters: filters(), sort: "created", dir: "desc", groupBy: "none", page: 5, pageSize: 15 }, NOW);
    expect(res).toMatchObject({ items: [], total: 16, page: 5 });
    expect(repo.totals).toHaveBeenCalledTimes(1);
  });

  it("an empty first page is a total of 0 with no count query", async () => {
    vi.mocked(repo.findPage).mockResolvedValue({ rows: [], total: null });
    const res = await svc.getItems(scopeOf(), { filters: filters(), sort: "created", dir: "desc", groupBy: "none", page: 1, pageSize: 15 }, NOW);
    expect(res.total).toBe(0);
    expect(repo.totals).not.toHaveBeenCalled();
  });
});

describe("getSummary", () => {
  const raw = (): TripSummaryRaw => ({
    sections: { enquiry: t(2, 500, 0, 4), quote: t(3, 3000.1, 300.2, 6), booking: t(1, 2000, 250, 2) },
    totals: t(4, 5000, 500, 8),
    groups: [
      { key: "quote:lost", label: "quote:lost", ...t(1) },
      { key: "booking:LOST", label: "booking:LOST", ...t(1) },
    ],
    countByStatus: [{ key: "quote:lost", label: "quote:lost", value: 2 }, { key: "quote:quoted", label: "x", value: 1 }],
    profitByAgent: [{ key: "u1", label: "Sam", value: 400 }, { key: "", label: "", value: 5 }],
    priceByTravelMonth: [{ key: "2027-02", label: "2027-02", value: 1000 }],
    priceByDestination: [{ key: "Spain", label: "Spain", value: 1000 }],
  });

  it("builds the section tiles, with 'all' the exact sum of the three kinds", async () => {
    vi.mocked(repo.summary).mockResolvedValue(raw());
    const res = await svc.getSummary(scopeOf(), { filters: filters(), groupBy: "none" }, NOW);
    expect(res.sections.all).toEqual({ count: 6, price: 5500.1, profit: 550.2, guests: 12, pricedCount: 6 });
    expect(res.sections.enquiry).toEqual(t(2, 500, 0, 4));
    expect(res.totals).toEqual(t(4, 5000, 500, 8));
  });

  it("labels groups and chart bars; a label shared by several kinds says which kind", async () => {
    vi.mocked(repo.summary).mockResolvedValue(raw());
    const res = await svc.getSummary(scopeOf(), { filters: filters(), groupBy: "status" }, NOW);
    expect(res.groups.map((g) => g.label)).toEqual(["Lost (quote)", "Lost (booking)"]);
    expect(res.charts.countByStatus.map((b) => b.label)).toEqual(["Lost (quote)", "Quoted"]);
    expect(res.charts.profitByAgent.map((b) => b.label)).toEqual(["Sam", "Unassigned"]);
    expect(res.charts.priceByTravelMonth[0]).toEqual({ key: "2027-02", label: "Feb 2027", value: 1000 });
  });

  it("a status label is plain when one kind is chosen, and names the kind only for kind all", async () => {
    vi.mocked(repo.summary).mockResolvedValue(raw());
    const one = await svc.getSummary(scopeOf(), { filters: filters({ kind: "quote" }), groupBy: "status" }, NOW);
    expect(one.groups.map((g) => g.label)).toEqual(["Lost", "Lost"]);
    expect(one.charts.countByStatus.map((b) => b.label)).toEqual(["Lost", "Quoted"]);
  });

  it("carries the priced-row count through (the divisor of an average price)", async () => {
    vi.mocked(repo.summary).mockResolvedValue({ ...raw(), totals: t(4, 5000, 500, 8, 3) });
    expect((await svc.getSummary(scopeOf(), { filters: filters(), groupBy: "none" }, NOW)).totals.pricedCount).toBe(3);
  });

  it("labels the other group kinds", async () => {
    const withGroups = (groups: Array<{ key: string; label: string }>): TripSummaryRaw => ({ ...raw(), groups: groups.map((g) => ({ ...g, ...t(1) })) });
    vi.mocked(repo.summary).mockResolvedValueOnce(withGroups([{ key: "enquiry", label: "enquiry" }]));
    expect((await svc.getSummary(scopeOf(), { filters: filters(), groupBy: "kind" }, NOW)).groups[0]!.label).toBe("Enquiries");
    vi.mocked(repo.summary).mockResolvedValueOnce(withGroups([{ key: "", label: "" }, { key: "u1", label: "Sam" }]));
    expect((await svc.getSummary(scopeOf(), { filters: filters(), groupBy: "agent" }, NOW)).groups.map((g) => g.label)).toEqual(["Unassigned", "Sam"]);
    vi.mocked(repo.summary).mockResolvedValueOnce(withGroups([{ key: "2027-02", label: "2027-02" }, { key: "", label: "" }]));
    expect((await svc.getSummary(scopeOf(), { filters: filters(), groupBy: "month" }, NOW)).groups.map((g) => g.label)).toEqual(["Feb 2027", "No travel date"]);
    vi.mocked(repo.summary).mockResolvedValueOnce(withGroups([{ key: "", label: "" }, { key: "Spain", label: "Spain" }]));
    expect((await svc.getSummary(scopeOf(), { filters: filters(), groupBy: "destination" }, NOW)).groups.map((g) => g.label)).toEqual(["No destination", "Spain"]);
  });
});

describe("getBoard", () => {
  it("kind all: one column per kind, empty ones included", async () => {
    vi.mocked(repo.board).mockResolvedValue([{ key: "quote", ...t(9, 90, 9, 18), items: [rawRow()] }]);
    const res = await svc.getBoard(scopeOf(), filters(), NOW);
    expect(vi.mocked(repo.board).mock.calls[0]![2]).toBe(true);
    expect(res.columns.map((c) => c.key)).toEqual(["enquiry", "quote", "booking"]);
    expect(res.columns[1]).toMatchObject({ key: "quote", kind: "quote", count: 9, price: 90 });
    expect(res.columns[1]!.items).toHaveLength(1);
    expect(res.columns[0]).toMatchObject({ count: 0, items: [] });
  });

  it("one kind: one column per stored status of that kind", async () => {
    vi.mocked(repo.board).mockResolvedValue([{ key: "quote:in_play", ...t(2), items: [rawRow({ status: "quote:in_play" })] }]);
    const res = await svc.getBoard(scopeOf(), filters({ kind: "quote" }), NOW);
    expect(vi.mocked(repo.board).mock.calls[0]![2]).toBe(false);
    expect(res.columns.map((c) => [c.key, c.label])).toEqual([
      ["quote:quoted", "Quoted"], ["quote:in_play", "In play"], ["quote:lost", "Lost"], ["quote:archived", "Archived"],
    ]);
    expect(res.columns[1]!.count).toBe(2);
  });
});

describe("getCalendar", () => {
  it("returns 12 months from the current UK month, empty ones too", async () => {
    vi.mocked(repo.calendar).mockResolvedValue([{ month: "2027-02", ...t(5, 50), items: [rawRow()] }]);
    const res = await svc.getCalendar(scopeOf(), filters(), NOW);
    expect(res.months).toHaveLength(TRIP_LIMITS.calendarMonths);
    expect(res.months[0]!.month).toBe("2026-12");
    expect(res.months[11]!.month).toBe("2027-11");
    expect(res.months[2]).toMatchObject({ month: "2027-02", count: 5 });
    expect(res.months[3]).toMatchObject({ count: 0, items: [] });
    expect(vi.mocked(repo.calendar).mock.calls[0]!.slice(2)).toEqual(["2026-12", "2027-12"]);
  });
});

describe("getOptions", () => {
  it("lists the agents by name, the destinations, and who can reassign", async () => {
    vi.mocked(opportunitiesService.getAgents).mockResolvedValue([
      { id: "b", name: "Zed", firstName: "Z" }, { id: "a", name: "", firstName: "Amy" }, { id: "c", name: null, firstName: null },
    ] as never);
    vi.mocked(repo.destinations).mockResolvedValue(["Spain", "Cyprus"]);
    vi.mocked(repo.findNonDealUserIds).mockResolvedValue([]);
    const res = await svc.getOptions(scopeOf());
    expect(res).toEqual({
      agents: [{ id: "a", name: "Amy" }, { id: "c", name: "Unknown" }, { id: "b", name: "Zed" }],
      destinations: ["Spain", "Cyprus"],
      canReassign: true,
    });
  });

  it("leaves out people whose only role is referral agent or social media manager", async () => {
    vi.mocked(opportunitiesService.getAgents).mockResolvedValue([
      { id: "a", name: "Amy", firstName: "Amy" }, { id: "r", name: "Ref", firstName: "Ref" }, { id: "s", name: "Social", firstName: "S" },
    ] as never);
    vi.mocked(repo.destinations).mockResolvedValue([]);
    vi.mocked(repo.findNonDealUserIds).mockResolvedValue(["r", "s"]);
    const res = await svc.getOptions(scopeOf());
    expect(res.agents).toEqual([{ id: "a", name: "Amy" }]);
    expect(repo.findNonDealUserIds).toHaveBeenCalledWith("org1");
  });

  it.each([["org_admin", true], ["branch_manager", true], ["platform_admin", true], ["agent", false], ["homeworker", false], ["social_media_manager", false]] as const)(
    "canReassign for %s is %s",
    async (role, expected) => {
      vi.mocked(opportunitiesService.getAgents).mockResolvedValue([]);
      vi.mocked(repo.destinations).mockResolvedValue([]);
      expect((await svc.getOptions(scopeOf({ orgRole: role, orgRoles: [role] }))).canReassign).toBe(expected);
    },
  );
});

describe("exportCsv activity log", () => {
  it("records the export with counts only, never the rows", async () => {
    vi.mocked(repo.findRows).mockResolvedValue([rawRow()]);
    await svc.exportCsv(scopeOf(), { filters: filters(), sort: "created", dir: "desc", columns: ["client"], ids: [] }, NOW);
    const [scope, action, entity, extra] = vi.mocked(activityLogService.recordEntity).mock.calls[0]!;
    expect(scope).toMatchObject({ orgId: "org1", userId: "u1" });
    expect(action).toBe("export.csv");
    expect(entity).toMatchObject({ type: "trip-explorer" });
    expect(extra).toMatchObject({ metadata: { rows: 1, truncated: false, selected: 0 } });
    expect(JSON.stringify(extra)).not.toContain("Ann Smith");
  });
});

describe("exportCsv", () => {
  it("is capped at exportMaxRows, ignores paging, and is named with today's London date", async () => {
    vi.mocked(repo.findRows).mockResolvedValue([rawRow()]);
    const res = await svc.exportCsv(scopeOf(), { filters: filters(), sort: "created", dir: "desc", columns: ["client", "price"], ids: [] }, NOW);
    expect(res.filename).toBe("trip-explorer-2026-12-11.csv");
    expect(res.csv).toBe("﻿Client,Price\r\nAnn Smith,1000.00\r\n");
    expect(res).toMatchObject({ rows: 1, truncated: false });
    const [, , order, page, opts] = vi.mocked(repo.findRows).mock.calls[0]!;
    expect(order.groupBy).toBe("none");
    // one row more than the cap is read, only to know whether the cap cut the result
    expect(page).toEqual({ offset: 0, limit: TRIP_LIMITS.exportMaxRows + 1 });
    expect(opts).toEqual({ ids: undefined });
  });

  it("reports the real row count and writes exactly the cap when more rows exist", async () => {
    const many = Array.from({ length: TRIP_LIMITS.exportMaxRows + 1 }, (_, i) => rawRow({ id: `quote:${i}` }));
    vi.mocked(repo.findRows).mockResolvedValue(many);
    const res = await svc.exportCsv(scopeOf(), { filters: filters(), sort: "created", dir: "desc", columns: ["client"], ids: [] }, NOW);
    expect(res).toMatchObject({ rows: TRIP_LIMITS.exportMaxRows, truncated: true });
    expect(res.csv.split("\r\n")).toHaveLength(TRIP_LIMITS.exportMaxRows + 2);
  });

  it("a selection ignores the filters (the scope still applies)", async () => {
    vi.mocked(repo.findRows).mockResolvedValue([rawRow()]);
    await svc.exportCsv(scopeOf(), { filters: filters({ kind: "booking", q: "nothing" }), sort: "created", dir: "desc", columns: ["client"], ids: ["quote:1"] }, NOW);
    const [scope, query, , , opts] = vi.mocked(repo.findRows).mock.calls[0]!;
    expect(scope).toMatchObject({ orgId: "org1" });
    expect(query.filters).toEqual(EMPTY_TRIP_FILTERS);
    expect(opts).toEqual({ ids: ["quote:1"] });
  });

  it("passes a selection through as ids (the repository still applies the scope)", async () => {
    vi.mocked(repo.findRows).mockResolvedValue([]);
    await svc.exportCsv(scopeOf(), { filters: filters(), sort: "created", dir: "desc", columns: ["client"], ids: ["quote:1", "booking:2"] }, NOW);
    expect(vi.mocked(repo.findRows).mock.calls[0]![4]).toEqual({ ids: ["quote:1", "booking:2"] });
  });
});

describe("saved views", () => {
  const stored = { id: "v1", name: "My view 1", filters: { kind: "quote" }, createdAt: new Date("2026-12-01T00:00:00Z") };

  it("lists only through the caller's org and user, re-reading filters through the schema", async () => {
    vi.mocked(repo.listViews).mockResolvedValue([stored, { ...stored, id: "v2", filters: { colour: "red" } }]);
    const res = await svc.listViews(scopeOf());
    expect(repo.listViews).toHaveBeenCalledWith("org1", "u1");
    expect(res[0]).toMatchObject({ id: "v1", filters: { ...EMPTY_TRIP_FILTERS, kind: "quote" }, createdAt: "2026-12-01T00:00:00.000Z" });
    expect(res[1]!.filters).toEqual(EMPTY_TRIP_FILTERS);
  });

  it("creates a view with a trimmed name", async () => {
    vi.mocked(repo.countViews).mockResolvedValue(3);
    vi.mocked(repo.createView).mockResolvedValue(stored);
    await svc.createView(scopeOf(), { name: "  My view 1 ", filters: filters({ kind: "quote" }) });
    expect(repo.createView).toHaveBeenCalledWith("org1", "u1", "My view 1", { ...EMPTY_TRIP_FILTERS, kind: "quote" });
  });

  it("refuses the 21st view with 409 trip_views_limit", async () => {
    vi.mocked(repo.countViews).mockResolvedValue(TRIP_LIMITS.savedViewsMax);
    await expect(svc.createView(scopeOf(), { name: "x", filters: filters() })).rejects.toMatchObject({ statusCode: 409, code: "trip_views_limit" });
    expect(repo.createView).not.toHaveBeenCalled();
  });

  it("refuses a bad name even if the validator was skipped", async () => {
    await expect(svc.createView(scopeOf(), { name: "   ", filters: filters() })).rejects.toMatchObject({ statusCode: 400 });
    await expect(svc.createView(scopeOf(), { name: "x".repeat(41), filters: filters() })).rejects.toMatchObject({ statusCode: 400 });
  });

  it("deleting somebody else's (or a missing) view is a 404", async () => {
    vi.mocked(repo.deleteView).mockResolvedValue(false);
    await expect(svc.deleteView(scopeOf(), "v9")).rejects.toMatchObject({ statusCode: 404 });
    expect(repo.deleteView).toHaveBeenCalledWith("org1", "u1", "v9");
    vi.mocked(repo.deleteView).mockResolvedValue(true);
    await expect(svc.deleteView(scopeOf(), "v1")).resolves.toBeUndefined();
  });

  it("views need an organisation and a user (a platform admin with none selected gets 403)", async () => {
    await expect(svc.listViews(scopeOf({ orgId: "" }))).rejects.toMatchObject({ statusCode: 403, code: "NO_ORGANISATION" });
    await expect(svc.listViews(scopeOf({ userId: null }))).rejects.toMatchObject({ statusCode: 401 });
    expect(repo.listViews).not.toHaveBeenCalled();
  });
});

describe("reassign", () => {
  const agents = () => vi.mocked(opportunitiesService.getAgents).mockResolvedValue([{ id: "a1", name: "Amy", firstName: "Amy" }] as never);

  it("moves each deal through transactionService.updateTransaction with the caller's scope", async () => {
    agents();
    vi.mocked(transactionService.updateTransaction).mockResolvedValue({} as never);
    const scope = scopeOf();
    const res = await svc.reassign(scope, { transactionIds: ["t1", "t2"], agentId: "a1" });
    expect(res).toEqual({ moved: 2, failed: [] });
    expect(transactionService.updateTransaction).toHaveBeenNthCalledWith(1, "t1", { user_id: "a1" }, scope);
    expect(transactionService.updateTransaction).toHaveBeenNthCalledWith(2, "t2", { user_id: "a1" }, scope);
  });

  it("a failure is collected per deal and never stops the batch; unexpected errors do not leak their text", async () => {
    agents();
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    vi.mocked(transactionService.updateTransaction)
      .mockResolvedValueOnce({} as never)
      .mockRejectedValueOnce(new AppError("Transaction not found", 404))
      .mockRejectedValueOnce(new Error("connection refused 10.0.0.5"))
      .mockResolvedValueOnce({} as never);
    const res = await svc.reassign(scopeOf(), { transactionIds: ["t1", "t2", "t3", "t4"], agentId: "a1" });
    expect(res.moved).toBe(2);
    expect(res.failed).toEqual([
      { transactionId: "t2", reason: "Transaction not found" },
      { transactionId: "t3", reason: "Could not move this deal" },
    ]);
    expect(transactionService.updateTransaction).toHaveBeenCalledTimes(4);
  });

  it("moves a duplicated id once", async () => {
    agents();
    vi.mocked(transactionService.updateTransaction).mockResolvedValue({} as never);
    const res = await svc.reassign(scopeOf(), { transactionIds: ["t1", "t1"], agentId: "a1" });
    expect(res.moved).toBe(1);
  });

  it("refuses an agent who is not in the caller's picker (400) before moving anything", async () => {
    agents();
    await expect(svc.reassign(scopeOf(), { transactionIds: ["t1"], agentId: "stranger" })).rejects.toMatchObject({ statusCode: 400 });
    expect(transactionService.updateTransaction).not.toHaveBeenCalled();
  });

  it.each(["agent", "homeworker", "social_media_manager", "referral_agent"] as const)("refuses %s with 403", async (role) => {
    agents();
    await expect(svc.reassign(scopeOf({ orgRole: role, orgRoles: [role] }), { transactionIds: ["t1"], agentId: "a1" })).rejects.toMatchObject({ statusCode: 403 });
    expect(transactionService.updateTransaction).not.toHaveBeenCalled();
  });

  it("the allowed roles are the owner's: admins and shop managers", () => {
    expect([...REASSIGN_ROLES].sort()).toEqual(["branch_manager", "org_admin", "platform_admin"]);
  });
});
