import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("./daily-brief.repository", () => ({
  dailyBriefRepository: {
    listBranches: vi.fn(),
    getLostCounts: vi.fn(),
    getDayBookings: vi.fn(),
    getBookingAgents: vi.fn(),
    getPeople: vi.fn(),
    getTaskLoad: vi.fn(),
    getTicketLoad: vi.fn(),
    getOverdueRecords: vi.fn(),
    getSignedInUserIds: vi.fn(),
    findFeed: vi.fn(),
    listTicks: vi.fn(),
    addTick: vi.fn(),
    removeTick: vi.fn(),
  },
}));
vi.mock("../organization-overview/organization-overview.repository", () => ({
  organizationOverviewRepository: {
    getTeamRoster: vi.fn(),
    getWindowTotals: vi.fn(),
    getOrgMonthlyTarget: vi.fn(),
    getActivityCounts: vi.fn(),
    getAgentBookingCounts: vi.fn(),
  },
}));
vi.mock("../plan/plan.service", () => ({ planService: { getOrgPlan: vi.fn() } }));
vi.mock("../branch/branch.service", () => ({ branchService: { assertBranchInOrg: vi.fn(), getById: vi.fn() } }));
vi.mock("../departures/departures.service", () => ({ departuresService: { briefRows: vi.fn() } }));

import { dailyBriefService as svc, resolveScope, scopeOptions } from "./daily-brief.service";
import { dailyBriefRepository as repo } from "./daily-brief.repository";
import { organizationOverviewRepository as overview } from "../organization-overview/organization-overview.repository";
import { departuresService } from "../departures/departures.service";
import type { BriefBranch } from "./daily-brief.types";
import type { TeamRosterEntry } from "../organization-overview/organization-overview.types";

const admin = { orgRole: "org_admin", orgId: "o1", branchId: null, userId: "u-admin" } as never;
const noOrg = { orgRole: "platform_admin", orgId: "", branchId: null, userId: "u-p" } as never;
const manager = { orgRole: "branch_manager", orgId: "o1", branchId: "b1", userId: "u-m" } as never;
// Monday 14 Dec 2026, 15:30 GMT
const NOW = new Date("2026-12-14T15:30:00Z");

const SHOP: BriefBranch = { id: "11111111-1111-4111-8111-111111111111", name: "Leeds", branchType: "shop" };
const SHOP2: BriefBranch = { id: "22222222-2222-4222-8222-222222222222", name: "York", branchType: "shop" };
const HOME: BriefBranch = { id: "33333333-3333-4333-8333-333333333333", name: "Pat's patch", branchType: "homeworker" };

function person(id: string, over: Partial<TeamRosterEntry> = {}): TeamRosterEntry {
  return { id, name: `${id} Smith`, firstName: id, avatarUrl: null, isHomeworker: false, branches: [], target: 0, ...over };
}

const zero = { profit: 0, bookings: 0 };
const totals = (over: Partial<Record<"day" | "dayPrev" | "last7" | "month", { profit: number; bookings: number }>> = {}) => ({
  day: zero, dayPrev: zero, last7: zero, month: zero, ...over,
});

function depRow(id: string, travelDate: string, finalBalanceDate: string) {
  return {
    bookingId: id, transactionId: "t", clientId: "c", clientName: `Client ${id}`, leadPassenger: "", travelDate, nights: 7, travellers: 2,
    title: null, destination: null, operatorName: null, operatorLogoUrl: null, haysRef: "H", supplierRef: "",
    checks: { checkIn: false, ticketsInHouse: true, passportInfo: true, ticketsPickUp: false, completed: false, fullyPaid: false },
    lastChange: null, finalBalanceDate, effectiveDue: finalBalanceDate, paidVia: null, owing: true, dueNow: false,
  };
}

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(repo.listBranches).mockResolvedValue([SHOP, SHOP2, HOME]);
  vi.mocked(overview.getTeamRoster).mockResolvedValue([person("a"), person("h", { isHomeworker: true })]);
  vi.mocked(overview.getWindowTotals).mockResolvedValue(totals());
  vi.mocked(overview.getOrgMonthlyTarget).mockResolvedValue(0);
  vi.mocked(overview.getActivityCounts).mockResolvedValue([]);
  vi.mocked(overview.getAgentBookingCounts).mockResolvedValue([]);
  vi.mocked(repo.getLostCounts).mockResolvedValue([]);
  vi.mocked(repo.getDayBookings).mockResolvedValue([]);
  vi.mocked(repo.getBookingAgents).mockResolvedValue([]);
  vi.mocked(repo.getPeople).mockResolvedValue([]);
  vi.mocked(repo.getTaskLoad).mockResolvedValue([]);
  vi.mocked(repo.getTicketLoad).mockResolvedValue([]);
  vi.mocked(repo.getOverdueRecords).mockResolvedValue([]);
  vi.mocked(repo.getSignedInUserIds).mockResolvedValue([]);
  vi.mocked(repo.findFeed).mockResolvedValue([]);
  vi.mocked(repo.listTicks).mockResolvedValue([]);
  vi.mocked(departuresService.briefRows).mockResolvedValue([]);
});

describe("access", () => {
  it.each([["getBrief", () => svc.getBrief(manager, "today", "agency", NOW)], ["setMeetingTick", () => svc.setMeetingTick(manager, "target", "2026-12-14", true, NOW)]])(
    "%s refuses a branch manager and reads nothing",
    async (_n, run) => {
      await expect(run()).rejects.toMatchObject({ statusCode: 403 });
      expect(repo.listBranches).not.toHaveBeenCalled();
      expect(repo.addTick).not.toHaveBeenCalled();
    },
  );

  it("fails closed without an agency context", async () => {
    await expect(svc.getBrief(noOrg, "today", "agency", NOW)).rejects.toMatchObject({ statusCode: 403 });
    expect(repo.listBranches).not.toHaveBeenCalled();
  });
});

describe("scope", () => {
  const branches = [SHOP, HOME];
  it("resolves agency, a shop and homeworkers", () => {
    expect(resolveScope("agency", branches)).toMatchObject({ kind: "agency", name: null });
    expect(resolveScope(`branch:${SHOP.id}`, branches)).toMatchObject({ kind: "branch", branchId: SHOP.id, name: "Leeds" });
    expect(resolveScope("homeworkers", branches)).toMatchObject({ kind: "homeworkers", homeworkerBranchIds: [HOME.id], name: "Homeworkers" });
  });
  it("refuses a branch of another agency or a homeworker branch used as a shop", () => {
    expect(() => resolveScope(`branch:${SHOP2.id}`, branches)).toThrow(expect.objectContaining({ statusCode: 404 }));
    expect(() => resolveScope(`branch:${HOME.id}`, branches)).toThrow(expect.objectContaining({ statusCode: 404 }));
    expect(() => resolveScope("homeworkers", [SHOP])).toThrow(expect.objectContaining({ statusCode: 404 }));
    expect(() => resolveScope("nonsense", branches)).toThrow(expect.objectContaining({ statusCode: 400 }));
  });
  it("offers a pill per shop and Homeworkers only when the agency has some", () => {
    expect(scopeOptions([SHOP, SHOP2, HOME]).map((s) => s.label)).toEqual(["Agency", "Leeds", "York", "Homeworkers"]);
    expect(scopeOptions([SHOP]).map((s) => s.label)).toEqual(["Agency", "Leeds"]);
  });
  it("rejects an unknown branch before reading any figure", async () => {
    await expect(svc.getBrief(admin, "today", "branch:99999999-9999-4999-8999-999999999999", NOW)).rejects.toMatchObject({ statusCode: 404 });
    expect(overview.getWindowTotals).not.toHaveBeenCalled();
  });
});

describe("getBrief", () => {
  it("builds the agency brief from the shared profit and activity reads, over the whole agency", async () => {
    vi.mocked(overview.getWindowTotals).mockResolvedValue(
      totals({ day: { profit: 800, bookings: 2 }, dayPrev: { profit: 500, bookings: 1 }, last7: { profit: 3000, bookings: 6 }, month: { profit: 5000, bookings: 10 } }),
    );
    vi.mocked(overview.getOrgMonthlyTarget).mockResolvedValue(20000);
    vi.mocked(overview.getActivityCounts).mockResolvedValue([{ agentId: "a", enquiries: 3, quotesSent: 1, followUpsDone: 0 }]);
    vi.mocked(overview.getAgentBookingCounts).mockResolvedValue([{ agentId: "a", bookings: 2 }]);
    vi.mocked(repo.getLostCounts).mockResolvedValue([{ agentId: "a", count: 1 }]);

    const brief = await svc.getBrief(admin, "today", "agency", NOW);

    expect(brief.date).toBe("2026-12-14");
    expect(brief.kpis.day).toEqual({ profit: 800, bookings: 2 });
    expect(brief.kpis.dayVsLastWeek).toEqual({ profit: 500, bookings: 1 });
    expect(brief.kpis.last7).toEqual({ profit: 3000, bookings: 6 });
    expect(brief.kpis.avgPerBooking).toBe(500);
    expect(brief.kpis.target).toMatchObject({ target: 20000, percent: 25, toGo: 15000 });
    expect(brief.counts.find((c) => c.key === "enquiries")).toMatchObject({ value: 3, agencyTotal: 3 });
    expect(brief.counts.find((c) => c.key === "lost")?.value).toBe(1);
    expect(brief.scopes.map((s) => s.label)).toEqual(["Agency", "Leeds", "York", "Homeworkers"]);
    // No branch narrowing anywhere in the agency view.
    expect(overview.getWindowTotals).toHaveBeenCalledWith("o1", expect.anything(), undefined);
    expect(overview.getOrgMonthlyTarget).toHaveBeenCalledWith("o1", expect.any(Date), undefined);
    expect(repo.getLostCounts).toHaveBeenCalledWith("o1", expect.anything(), undefined);
    expect(repo.findFeed).toHaveBeenCalledWith("o1", expect.anything(), null, 8);
  });

  it("reads the bounded departures window with this Sunday as the balance cut-off, never the whole future", async () => {
    await svc.getBrief(admin, "today", "agency", NOW);
    expect(departuresService.briefRows).toHaveBeenCalledWith(admin, { days: 7, balanceDueByYmd: "2026-12-20" }, NOW, undefined);
  });

  it("follows the deal's branch for one shop in every read, and shows its agency share", async () => {
    const brief = await svc.getBrief(admin, "yesterday", `branch:${SHOP.id}`, NOW);
    expect(brief.date).toBe("2026-12-13");
    expect(brief.scopeName).toBe("Leeds");
    expect(brief.kpis.dayVsLastWeek).toBeNull();
    expect(brief.kpis.target.target).toBeNull();
    expect(brief.counts.every((c) => c.lastWeek === null)).toBe(true);
    const ids = [SHOP.id];
    expect(overview.getWindowTotals).toHaveBeenCalledWith("o1", expect.anything(), ids);
    expect(overview.getOrgMonthlyTarget).toHaveBeenCalledWith("o1", expect.any(Date), ids);
    expect(overview.getActivityCounts).toHaveBeenCalledWith("o1", expect.anything(), ids);
    expect(overview.getAgentBookingCounts).toHaveBeenCalledWith("o1", expect.anything(), ids);
    expect(repo.getLostCounts).toHaveBeenCalledWith("o1", expect.anything(), ids);
    expect(repo.getDayBookings).toHaveBeenCalledWith("o1", expect.anything(), 50, ids);
    expect(overview.getTeamRoster).toHaveBeenCalledWith("o1", SHOP.id);
    expect(departuresService.briefRows).toHaveBeenCalledWith(admin, expect.anything(), NOW, SHOP.id);
    // The agency's own (unnarrowed) counts are read too, for "N of M across the agency".
    expect(overview.getActivityCounts).toHaveBeenCalledWith("o1", expect.anything());
  });

  it("reads all the homeworker branches in ONE query per figure, not one per branch", async () => {
    const HOME2: BriefBranch = { id: "44444444-4444-4444-8444-444444444444", name: "Sam's patch", branchType: "homeworker" };
    vi.mocked(repo.listBranches).mockResolvedValue([SHOP, HOME, HOME2]);
    vi.mocked(overview.getWindowTotals).mockResolvedValue(totals({ month: { profit: 200, bookings: 2 } }));
    vi.mocked(overview.getOrgMonthlyTarget).mockResolvedValue(2000);
    const brief = await svc.getBrief(admin, "today", "homeworkers", NOW);
    const ids = [HOME.id, HOME2.id];
    expect(overview.getWindowTotals).toHaveBeenCalledTimes(1);
    expect(overview.getWindowTotals).toHaveBeenCalledWith("o1", expect.anything(), ids);
    expect(overview.getOrgMonthlyTarget).toHaveBeenCalledTimes(1);
    expect(overview.getOrgMonthlyTarget).toHaveBeenCalledWith("o1", expect.any(Date), ids);
    expect(brief.kpis.month).toMatchObject({ profit: 200, bookings: 2 });
    expect(brief.kpis.target.target).toBe(2000);
    expect(brief.agents.rows.map((r) => r.id)).toEqual(["h"]);
    expect(brief.scopeName).toBe("Homeworkers");
  });

  it("adds a row for a deal owner who is not on the roster, so the table adds up to the cards", async () => {
    vi.mocked(overview.getActivityCounts).mockResolvedValue([
      { agentId: "a", enquiries: 2, quotesSent: 0, followUpsDone: 0 },
      { agentId: "boss", enquiries: 1, quotesSent: 0, followUpsDone: 0 },
    ]);
    vi.mocked(repo.getPeople).mockResolvedValue([{ id: "boss", name: "Olive Owner", avatarUrl: null }]);
    const brief = await svc.getBrief(admin, "today", "agency", NOW);
    expect(repo.getPeople).toHaveBeenCalledWith("o1", ["boss"]);
    expect(brief.agents.rows.map((r) => r.id).sort()).toEqual(["a", "boss", "h"]);
    const cards = brief.counts.find((c) => c.key === "enquiries")?.value;
    expect(brief.agents.totals.enquiries).toBe(cards);
    expect(cards).toBe(3);
  });

  it("narrows departures and payments to the shop by each deal's branch", async () => {
    vi.mocked(departuresService.briefRows).mockResolvedValue([depRow("in", "2026-12-15", "2026-12-01"), depRow("out", "2026-12-15", "2026-12-01")]);
    vi.mocked(repo.getBookingAgents).mockResolvedValue([
      { bookingId: "in", agentId: "a", agentName: "Ann", branchId: SHOP.id },
      { bookingId: "out", agentId: "b", agentName: "Bo", branchId: SHOP2.id },
    ]);
    const brief = await svc.getBrief(admin, "today", `branch:${SHOP.id}`, NOW);
    expect(brief.departures.flatMap((d) => d.trips.map((t) => t.bookingId))).toEqual(["in"]);
    expect(brief.payments.rows.map((r) => r.bookingId)).toEqual(["in"]);
  });

  it("scopes the feed to the view's branches and roster, and not at all for the agency", async () => {
    vi.mocked(overview.getTeamRoster).mockResolvedValue([person("a")]);
    await svc.getBrief(admin, "today", `branch:${SHOP.id}`, NOW);
    expect(repo.findFeed).toHaveBeenCalledWith("o1", expect.anything(), { branchIds: [SHOP.id], actorIds: ["a"] }, 8);
  });

  it("adds Check in points only for today: no sign-in today and no enquiries yesterday", async () => {
    vi.mocked(overview.getTeamRoster).mockResolvedValue([person("a"), person("b"), person("c")]);
    vi.mocked(repo.getSignedInUserIds).mockResolvedValue(["a"]);
    vi.mocked(overview.getActivityCounts).mockResolvedValue([{ agentId: "c", enquiries: 2, quotesSent: 0, followUpsDone: 0 }]);
    const today = await svc.getBrief(admin, "today", "agency", NOW);
    expect(today.meeting.points.filter((p) => p.kind === "Check in").map((p) => p.key)).toEqual(["checkin:b"]);
    const yesterday = await svc.getBrief(admin, "yesterday", "agency", NOW);
    expect(yesterday.meeting.points.some((p) => p.kind === "Check in")).toBe(false);
    expect(repo.getSignedInUserIds).toHaveBeenCalledTimes(1);
  });

  it("marks the points the agency has already ticked", async () => {
    vi.mocked(overview.getOrgMonthlyTarget).mockResolvedValue(10000);
    vi.mocked(repo.listTicks).mockResolvedValue([{ pointKey: "target", tickedByName: "Tina Hay" }]);
    const brief = await svc.getBrief(admin, "today", "agency", NOW);
    expect(brief.meeting.date).toBe("2026-12-14");
    expect(brief.meeting.points.find((p) => p.key === "target")).toMatchObject({ ticked: true, tickedByName: "Tina Hay" });
    expect(repo.listTicks).toHaveBeenCalledWith("o1", "2026-12-14");
  });
});

describe("setMeetingTick", () => {
  it("ticks and unticks for the agency, stamping the person", async () => {
    await expect(svc.setMeetingTick(admin, "target", "2026-12-14", true, NOW)).resolves.toEqual({ key: "target", date: "2026-12-14", ticked: true });
    expect(repo.addTick).toHaveBeenCalledWith("o1", "2026-12-14", "target", "u-admin");
    await svc.setMeetingTick(admin, "target", "2026-12-13", false, NOW);
    expect(repo.removeTick).toHaveBeenCalledWith("o1", "2026-12-13", "target");
  });

  it("only changes today's or yesterday's meeting", async () => {
    await expect(svc.setMeetingTick(admin, "target", "2026-12-01", true, NOW)).rejects.toMatchObject({ statusCode: 400 });
    expect(repo.addTick).not.toHaveBeenCalled();
  });
});
