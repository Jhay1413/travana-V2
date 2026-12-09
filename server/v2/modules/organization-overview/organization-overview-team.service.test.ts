import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("./organization-overview.repository", () => ({
  organizationOverviewRepository: {
    getHeadlineTotals: vi.fn(),
    getTeamRoster: vi.fn(),
    getAgentsPerformance: vi.fn(),
    getAgentPeriodTotals: vi.fn(),
    getAgentBookingCounts: vi.fn(),
    getMonthlyProfit: vi.fn(),
    getOrgYearlyTargets: vi.fn(),
    getActivityCounts: vi.fn(),
  },
}));
vi.mock("../plan/plan.service", () => ({ planService: { getOrgPlan: vi.fn() } }));
vi.mock("../branch/branch.service", () => ({ branchService: { assertBranchInOrg: vi.fn(), getById: vi.fn() } }));

import { organizationOverviewTeamService as svc } from "./organization-overview-team.service";
import { organizationOverviewRepository as repo } from "./organization-overview.repository";
import { branchService } from "../branch/branch.service";
import type { TeamRosterEntry } from "./organization-overview.types";

const scope = { orgRole: "org_admin", orgId: "o1", branchId: null } as never;
const noOrg = { orgRole: "platform_admin", orgId: "", branchId: null } as never;
// Wednesday 9 Dec 2026, GMT
const NOW = new Date("2026-12-09T12:00:00Z");
const fig = (profit: number, sales: number, bookings: number) => ({ profit, sales, bookings });

function person(id: string, over: Partial<TeamRosterEntry> = {}): TeamRosterEntry {
  return { id, name: id, firstName: id, avatarUrl: null, isHomeworker: false, branches: [], target: 0, ...over };
}

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(repo.getTeamRoster).mockResolvedValue([person("a", { target: 100 })]);
  vi.mocked(repo.getAgentPeriodTotals).mockResolvedValue([]);
  vi.mocked(repo.getActivityCounts).mockResolvedValue([]);
  vi.mocked(repo.getAgentBookingCounts).mockResolvedValue([]);
});

describe("fail-closed scope", () => {
  it.each([
    ["getHeadline", () => svc.getHeadline(noOrg)],
    ["getTeamSales", () => svc.getTeamSales(noOrg)],
    ["exportTeamSalesCsv", () => svc.exportTeamSalesCsv(noOrg)],
    ["getProfitTrend", () => svc.getProfitTrend(noOrg)],
    ["getTeamActivity", () => svc.getTeamActivity(noOrg, "today")],
  ])("%s throws 403 without an org context and reads nothing", async (_n, run) => {
    await expect(run()).rejects.toMatchObject({ statusCode: 403 });
    expect(repo.getHeadlineTotals).not.toHaveBeenCalled();
    expect(repo.getAgentPeriodTotals).not.toHaveBeenCalled();
    expect(repo.getMonthlyProfit).not.toHaveBeenCalled();
    expect(repo.getActivityCounts).not.toHaveBeenCalled();
  });

  it("validates an optional branch in the org before reading", async () => {
    vi.mocked(branchService.assertBranchInOrg).mockRejectedValue(Object.assign(new Error("Branch not found"), { statusCode: 404 }));
    await expect(svc.getTeamSales(scope, "bx")).rejects.toMatchObject({ statusCode: 404 });
    expect(repo.getAgentPeriodTotals).not.toHaveBeenCalled();
  });
});

describe("getHeadline", () => {
  it("passes London windows and the branch, and builds the comparisons", async () => {
    const z = { profit: 0, bookings: 0 };
    vi.mocked(repo.getHeadlineTotals).mockResolvedValue({
      today: { profit: 10, bookings: 1 }, todayPrev: { profit: 5, bookings: 1 }, week: z, weekPrev: z,
      month: { profit: 100, bookings: 4 }, monthPrev: { profit: 60, bookings: 3 }, prevFullMonth: { profit: 200, bookings: 8 },
    });
    const h = await svc.getHeadline(scope, "b1", NOW);
    expect(branchService.assertBranchInOrg).toHaveBeenCalledWith("b1", "o1");
    const [org, windows, branch] = vi.mocked(repo.getHeadlineTotals).mock.calls[0];
    expect(org).toBe("o1");
    expect(branch).toBe("b1");
    expect(windows.today.from.toISOString()).toBe("2026-12-09T00:00:00.000Z");
    expect(h.today).toMatchObject({ profit: 10, previousProfit: 5 });
    expect(h.week.previousProfit).toBeNull();
    expect(h.avgPerBooking).toEqual({ value: 25, previous: 25 });
    expect(h.workingDaysLeft).toBe(20); // Wed 9 .. Thu 31 Dec 2026, Mon-Sat (Sundays 13, 20, 27 off)
  });
});

describe("getTeamSales", () => {
  it("loads only the roster (not the full agents-performance) and sorts by its own month profit", async () => {
    vi.mocked(repo.getTeamRoster).mockResolvedValue([person("low"), person("high")]);
    vi.mocked(repo.getAgentPeriodTotals).mockResolvedValue([
      { agentId: "low", today: fig(0, 0, 0), week: fig(0, 0, 0), month: fig(10, 0, 1) },
      { agentId: "high", today: fig(0, 0, 0), week: fig(0, 0, 0), month: fig(99, 0, 1) },
    ]);
    const r = await svc.getTeamSales(scope, "b1", NOW);
    expect(repo.getTeamRoster).toHaveBeenCalledWith("o1", "b1");
    expect(repo.getAgentsPerformance).not.toHaveBeenCalled();
    expect(r.rows.map((x) => x.id)).toEqual(["high", "low"]);
  });

  it("uses the roster and the three London windows", async () => {
    vi.mocked(repo.getAgentPeriodTotals).mockResolvedValue([
      { agentId: "a", today: fig(1, 2, 1), week: fig(3, 4, 1), month: fig(40, 50, 2) },
      { agentId: null, today: fig(1, 1, 1), week: fig(1, 1, 1), month: fig(1, 1, 1) },
    ]);
    const r = await svc.getTeamSales(scope, undefined, NOW);
    const windows = vi.mocked(repo.getAgentPeriodTotals).mock.calls[0][1];
    expect(windows.week.from.toISOString()).toBe("2026-12-07T00:00:00.000Z");
    expect(windows.month.to.toISOString()).toBe("2027-01-01T00:00:00.000Z");
    expect(r.rows[0]).toMatchObject({ id: "a", toGo: 60 });
    expect(r.totals.month.profit).toBe(41);
    expect(r.totals.toGo).toBe(60);
  });

  it("reconciles with the headline figure for the same windows", async () => {
    const rows = [
      { agentId: "a", today: fig(10, 0, 1), week: fig(30, 0, 2), month: fig(90, 0, 3) },
      { agentId: "ex", today: fig(5, 0, 1), week: fig(5, 0, 1), month: fig(5, 0, 1) },
    ];
    vi.mocked(repo.getAgentPeriodTotals).mockResolvedValue(rows);
    const r = await svc.getTeamSales(scope, undefined, NOW);
    expect(r.totals.today.profit).toBe(15);
    expect(r.totals.week.profit).toBe(35);
    expect(r.totals.month.profit).toBe(95);
    expect(r.totals.month.bookings).toBe(4);
  });
});

describe("exportTeamSalesCsv", () => {
  it("names the file with the London date", async () => {
    const { csv, filename } = await svc.exportTeamSalesCsv(scope, undefined, new Date("2026-06-29T23:30:00Z"));
    expect(filename).toBe("team-sales-2026-06-30.csv");
    expect(csv.startsWith("﻿Name,Type,Branch")).toBe(true);
    expect(branchService.getById).not.toHaveBeenCalled();
  });

  it("adds the branch name slug to the filename in a branch view", async () => {
    vi.mocked(branchService.getById).mockResolvedValue({ id: "b1", name: "Leeds & York (Main)!" } as never);
    const { filename } = await svc.exportTeamSalesCsv(scope, "b1", new Date("2026-06-29T23:30:00Z"));
    expect(branchService.getById).toHaveBeenCalledWith("b1", scope);
    expect(filename).toBe("team-sales-leeds-york-main-2026-06-30.csv");
  });
});

describe("getProfitTrend", () => {
  it("defaults to six months, spans the year boundary and loads targets for both years", async () => {
    vi.mocked(repo.getMonthlyProfit).mockResolvedValue([{ month: "2026-01", commission: 500, bookings: 2 }]);
    vi.mocked(repo.getOrgYearlyTargets).mockImplementation(async (_o, year) =>
      year === 2025 ? new Map([[12, 1000]]) : new Map([[1, 2000]]),
    );
    const r = await svc.getProfitTrend(scope, undefined, undefined, new Date("2026-01-10T12:00:00Z"));
    expect(r.months).toBe(6);
    expect(r.rows.map((x) => x.month)).toEqual(["2025-08", "2025-09", "2025-10", "2025-11", "2025-12", "2026-01"]);
    expect(r.rows[4].target).toBe(1000);
    expect(r.rows[5]).toEqual({ month: "2026-01", profit: 500, bookings: 2, target: 2000 });
    expect(r.rows[0].target).toBeNull();
    expect(repo.getOrgYearlyTargets).toHaveBeenCalledTimes(2);
    const range = vi.mocked(repo.getMonthlyProfit).mock.calls[0][1];
    expect(range.from.toISOString()).toBe("2025-07-31T23:00:00.000Z");
    expect(range.to.toISOString()).toBe("2026-02-01T00:00:00.000Z");
  });

  it("February ending also reaches back into the previous year, and branch is forwarded", async () => {
    vi.mocked(repo.getMonthlyProfit).mockResolvedValue([]);
    vi.mocked(repo.getOrgYearlyTargets).mockResolvedValue(new Map());
    const r = await svc.getProfitTrend(scope, 6, "b1", new Date("2026-02-10T12:00:00Z"));
    expect(r.rows[0].month).toBe("2025-09");
    expect(r.rows[5].month).toBe("2026-02");
    expect(repo.getOrgYearlyTargets).toHaveBeenCalledWith("o1", 2025, "b1");
    expect(repo.getOrgYearlyTargets).toHaveBeenCalledWith("o1", 2026, "b1");
  });

  it("one month needs only the current year's targets", async () => {
    vi.mocked(repo.getMonthlyProfit).mockResolvedValue([]);
    vi.mocked(repo.getOrgYearlyTargets).mockResolvedValue(new Map());
    await svc.getProfitTrend(scope, 1, undefined, NOW);
    expect(repo.getOrgYearlyTargets).toHaveBeenCalledTimes(1);
  });
});

describe("getTeamActivity", () => {
  it("counts bookings for the requested period and handles zero quotes", async () => {
    vi.mocked(repo.getTeamRoster).mockResolvedValue([person("a"), person("b")]);
    vi.mocked(repo.getActivityCounts).mockResolvedValue([{ agentId: "a", enquiries: 3, quotesSent: 2, followUpsDone: 1 }]);
    vi.mocked(repo.getAgentBookingCounts).mockResolvedValue([
      { agentId: "a", bookings: 4 },
      { agentId: "b", bookings: 2 },
    ]);
    const week = await svc.getTeamActivity(scope, "week", undefined, NOW);
    expect(week.rows[0]).toMatchObject({ id: "a", bookings: 4, quotesSent: 2, conversion: 2 });
    expect(week.rows[1]).toMatchObject({ id: "b", bookings: 2, quotesSent: 0, conversion: 0 });
    expect(week.totals).toMatchObject({ bookings: 6, quotesSent: 2, conversion: 3 });
    const window = vi.mocked(repo.getActivityCounts).mock.calls[0][1];
    expect(window.from.toISOString()).toBe("2026-12-07T00:00:00.000Z");
    expect(window.to.toISOString()).toBe("2026-12-10T00:00:00.000Z");
  });

  it("queries only the requested period's window, not all three", async () => {
    await svc.getTeamActivity(scope, "today", undefined, NOW);
    expect(repo.getAgentPeriodTotals).not.toHaveBeenCalled();
    expect(repo.getAgentsPerformance).not.toHaveBeenCalled();
    const [, bookingWindow] = vi.mocked(repo.getAgentBookingCounts).mock.calls[0];
    expect(bookingWindow.from.toISOString()).toBe("2026-12-09T00:00:00.000Z");
    expect(bookingWindow.to.toISOString()).toBe("2026-12-10T00:00:00.000Z");
  });

  it("passes the roster user ids and the branch so unstamped branch tasks can be claimed", async () => {
    vi.mocked(repo.getTeamRoster).mockResolvedValue([person("a"), person("b")]);
    await svc.getTeamActivity(scope, "month", "b1", NOW);
    expect(repo.getActivityCounts).toHaveBeenCalledWith("o1", expect.anything(), "b1", ["a", "b"]);
    expect(repo.getAgentBookingCounts).toHaveBeenCalledWith("o1", expect.anything(), "b1");
  });
});
