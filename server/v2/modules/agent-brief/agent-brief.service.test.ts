import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("./agent-brief.repository", () => ({
  agentBriefRepository: {
    listEnquiries: vi.fn(),
    listQuotes: vi.fn(),
    listBookings: vi.fn(),
    listLost: vi.fn(),
    countMessagesSent: vi.fn(),
    getDayAggregates: vi.fn(),
    listOpenTasks: vi.fn(),
    listOpenTickets: vi.fn(),
    getMonthTarget: vi.fn(),
    getNote: vi.fn(),
    upsertNote: vi.fn(),
  },
}));
vi.mock("../agent-profile/agent-profile.repository", () => ({
  agentProfileRepository: { listMemberships: vi.fn(), findSubjectUser: vi.fn(), getWindowTotals: vi.fn(), findOrganisationName: vi.fn() },
}));
vi.mock("../balances/balances.repository", () => ({ balancesRepository: { listPage: vi.fn() } }));
vi.mock("../daily-brief/daily-brief.repository", () => ({
  dailyBriefRepository: { getTaskLoad: vi.fn(), getTicketLoad: vi.fn(), getBookingAgents: vi.fn(), getLostCounts: vi.fn() },
}));
vi.mock("../organization-overview/organization-overview.repository", () => ({
  organizationOverviewRepository: { getTeamRoster: vi.fn(), getActivityCounts: vi.fn() },
}));
vi.mock("../departures/departures.service", () => ({ departuresService: { briefRows: vi.fn() } }));
vi.mock("../activity-log/activity-log.service", () => ({ activityLogService: { recordEntity: vi.fn() } }));
vi.mock("../plan/plan.service", () => ({ planService: { getOrgPlan: vi.fn() } }));
vi.mock("../branch/branch.service", () => ({ branchService: { assertBranchInOrg: vi.fn(), getById: vi.fn() } }));

import { agentBriefService as svc } from "./agent-brief.service";
import { agentBriefRepository as repo } from "./agent-brief.repository";
import { agentProfileRepository as profile } from "../agent-profile/agent-profile.repository";
import { balancesRepository } from "../balances/balances.repository";
import { dailyBriefRepository as daily } from "../daily-brief/daily-brief.repository";
import { organizationOverviewRepository as overview } from "../organization-overview/organization-overview.repository";
import { departuresService } from "../departures/departures.service";
import { activityLogService } from "../activity-log/activity-log.service";

const admin = { orgRole: "org_admin", orgId: "o1", branchId: null, userId: "u-admin" } as never;
const noOrg = { orgRole: "platform_admin", orgId: "", branchId: null, userId: "u-p" } as never;
const manager = { orgRole: "branch_manager", orgId: "o1", branchId: "b1", userId: "u-m" } as never;
// Monday 14 Dec 2026, 15:30 GMT
const NOW = new Date("2026-12-14T15:30:00Z");

const MEMBERSHIP = { branchId: "b1", branchName: "Durham", branchType: "shop", openingPattern: null, orgRole: "agent", isActive: true, joinedAt: new Date("2025-01-01") };
const SUBJECT = {
  id: "u-sam", name: "Sam Patel", firstName: "Sam", lastName: "Patel", email: "sam@x.test", phone: "", image: null, createdAt: new Date("2025-01-01"), hrStartDate: null, organisationName: "Tinas",
};
const zero = { profit: 0, bookings: 0, sales: 0 };

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(profile.listMemberships).mockResolvedValue([MEMBERSHIP]);
  vi.mocked(profile.findSubjectUser).mockResolvedValue(SUBJECT);
  vi.mocked(profile.getWindowTotals).mockResolvedValue(zero);
  vi.mocked(repo.getMonthTarget).mockResolvedValue(0);
  vi.mocked(repo.listEnquiries).mockResolvedValue([]);
  vi.mocked(repo.listQuotes).mockResolvedValue([]);
  vi.mocked(repo.listBookings).mockResolvedValue([]);
  vi.mocked(repo.listLost).mockResolvedValue([]);
  vi.mocked(repo.countMessagesSent).mockResolvedValue(0);
  vi.mocked(repo.getDayAggregates).mockResolvedValue({ quotedValue: 0, quotedProfit: 0, bookedValue: 0, enquirySources: [] });
  vi.mocked(overview.getActivityCounts).mockResolvedValue([]);
  vi.mocked(daily.getLostCounts).mockResolvedValue([]);
  vi.mocked(repo.listOpenTasks).mockResolvedValue([]);
  vi.mocked(repo.listOpenTickets).mockResolvedValue([]);
  vi.mocked(repo.getNote).mockResolvedValue(null);
  vi.mocked(overview.getTeamRoster).mockResolvedValue([
    { id: "u-sam", name: "Sam Patel", firstName: "Sam", avatarUrl: null, isHomeworker: false, branches: [], target: 0 },
    { id: "u-ann", name: "Ann Bell", firstName: "Ann", avatarUrl: null, isHomeworker: false, branches: [], target: 0 },
  ]);
  vi.mocked(daily.getTaskLoad).mockResolvedValue([]);
  vi.mocked(daily.getTicketLoad).mockResolvedValue([]);
  vi.mocked(daily.getBookingAgents).mockResolvedValue([]);
  vi.mocked(departuresService.briefRows).mockResolvedValue([]);
  vi.mocked(balancesRepository.listPage).mockResolvedValue({ rows: [], total: 0 });
});

describe("access", () => {
  it.each([
    ["getBrief", () => svc.getBrief(manager, "u-sam", "today", NOW)],
    ["getNote", () => svc.getNote(manager, "u-sam")],
    ["saveNote", () => svc.saveNote(manager, "u-sam", "text")],
  ])("%s refuses a branch manager and reads nothing", async (_n, run) => {
    await expect(run()).rejects.toMatchObject({ statusCode: 403 });
    expect(profile.listMemberships).not.toHaveBeenCalled();
    expect(repo.upsertNote).not.toHaveBeenCalled();
  });

  it("fails closed without an agency context", async () => {
    await expect(svc.getBrief(noOrg, "u-sam", "today", NOW)).rejects.toMatchObject({ statusCode: 403 });
    expect(profile.listMemberships).not.toHaveBeenCalled();
  });

  it("answers 404 for a person who is not a member of the agency, before reading any figure", async () => {
    vi.mocked(profile.listMemberships).mockResolvedValue([]);
    await expect(svc.getBrief(admin, "u-other", "today", NOW)).rejects.toMatchObject({ statusCode: 404 });
    expect(profile.listMemberships).toHaveBeenCalledWith("u-other", "o1");
    expect(repo.listEnquiries).not.toHaveBeenCalled();
    expect(profile.getWindowTotals).not.toHaveBeenCalled();
    await expect(svc.getNote(admin, "u-other")).rejects.toMatchObject({ statusCode: 404 });
    await expect(svc.saveNote(admin, "u-other", "x")).rejects.toMatchObject({ statusCode: 404 });
    expect(repo.upsertNote).not.toHaveBeenCalled();
  });
});

describe("getBrief", () => {
  it("reads every list for this person in this agency and the right day windows", async () => {
    const out = await svc.getBrief(admin, "u-sam", "today", NOW);
    expect(out.day).toBe("today");
    expect(out.date).toBe("2026-12-14");
    expect(repo.listEnquiries).toHaveBeenCalledWith("o1", "u-sam", expect.objectContaining({ from: expect.any(Date), to: expect.any(Date) }), NOW, 50);
    const [, , window] = vi.mocked(repo.listQuotes).mock.calls[0];
    expect(window.from.toISOString()).toBe("2026-12-14T00:00:00.000Z");
    expect(window.to.toISOString()).toBe("2026-12-15T00:00:00.000Z");
    expect(vi.mocked(profile.getWindowTotals).mock.calls[0][0]).toMatchObject({ orgId: "o1", userId: "u-sam" });
  });

  it("reads yesterday's window and the target of yesterday's month", async () => {
    const first = new Date("2027-01-01T10:00:00Z");
    await svc.getBrief(admin, "u-sam", "yesterday", first);
    expect(repo.getMonthTarget).toHaveBeenCalledWith("o1", "u-sam", 2026, 12);
    const [, , window] = vi.mocked(repo.listBookings).mock.calls[0];
    expect(window.from.toISOString()).toBe("2026-12-31T00:00:00.000Z");
  });

  it("marks figures that are not stored yet as null", async () => {
    const out = await svc.getBrief(admin, "u-sam", "today", NOW);
    expect(out.agent.onlineSince).toBeNull();
    expect(out.stats.firstReplyMinutes).toBeNull();
    expect(out.stats.teamFirstReplyMinutes).toBeNull();
    expect(out.points.some((p) => (p.kind as string) === "Speed")).toBe(false);
  });

  it("describes the person and builds the switcher with late counts", async () => {
    vi.mocked(daily.getTaskLoad).mockResolvedValue([{ userId: "u-ann", open: 3, overdue: 2 }]);
    vi.mocked(daily.getTicketLoad).mockResolvedValue([{ userId: "u-ann", open: 1, overdue: 1 }]);
    const out = await svc.getBrief(admin, "u-sam", "today", NOW);
    expect(out.agent).toMatchObject({ id: "u-sam", name: "Sam Patel", firstName: "Sam", role: "Agent", base: "Durham" });
    expect(out.switcher.map((s) => [s.id, s.lateCount])).toEqual([["u-ann", 3], ["u-sam", 0]]);
  });

  it("adds the person to the switcher when they are not on the sales roster", async () => {
    vi.mocked(overview.getTeamRoster).mockResolvedValue([]);
    const out = await svc.getBrief(admin, "u-sam", "today", NOW);
    expect(out.switcher.map((s) => s.id)).toEqual(["u-sam"]);
  });

  it("builds profit, target and average from the profile totals", async () => {
    vi.mocked(profile.getWindowTotals)
      .mockResolvedValueOnce({ profit: 214, bookings: 1, sales: 3450 })
      .mockResolvedValueOnce({ profit: 410, bookings: 3, sales: 0 })
      .mockResolvedValueOnce({ profit: 1120, bookings: 4, sales: 0 });
    vi.mocked(repo.getMonthTarget).mockResolvedValue(3000);
    const out = await svc.getBrief(admin, "u-sam", "today", NOW);
    expect(out.kpis).toMatchObject({ dayProfit: 214, dayBookings: 1, last7Profit: 410, monthProfit: 1120, monthBookings: 4, avgPerBooking: 280, monthKey: "2026-12" });
    expect(out.kpis.target).toMatchObject({ target: 3000, toGo: 1880 });
    expect(out.points.at(-1)?.kind).toBe("Target");
  });

  it("takes the stat counts from uncapped totals, not from the capped lists", async () => {
    vi.mocked(repo.countMessagesSent).mockResolvedValue(7);
    vi.mocked(overview.getActivityCounts).mockResolvedValue([{ agentId: "u-sam", enquiries: 80, quotesSent: 61, followUpsDone: 0 }]);
    vi.mocked(daily.getLostCounts).mockResolvedValue([{ agentId: "u-sam", count: 3 }, { agentId: "u-ann", count: 9 }]);
    vi.mocked(repo.getDayAggregates).mockResolvedValue({ quotedValue: 9000, quotedProfit: 800, bookedValue: 5000, enquirySources: ["SHOP", "INSTAGRAM"] });
    vi.mocked(profile.getWindowTotals).mockResolvedValue({ profit: 0, bookings: 55, sales: 0 });
    vi.mocked(daily.getTaskLoad).mockResolvedValue([{ userId: "u-sam", open: 70, overdue: 4 }]);
    const out = await svc.getBrief(admin, "u-sam", "today", NOW);
    expect(out.stats).toMatchObject({ enquiries: 80, quotes: 61, bookings: 55, lost: 3, messagesSent: 7, quotedValue: 9000, quotedProfit: 800, bookedValue: 5000, enquirySources: ["Instagram"] });
    expect(out.tasks).toMatchObject({ open: 70, overdue: 4 });
    expect(out.switcher.find((s) => s.id === "u-sam")?.lateCount).toBe(4);
  });

  it("keeps only this person's departures and balances", async () => {
    const dep = (bookingId: string) =>
      ({
        bookingId, transactionId: "t", clientId: "c", clientName: `C ${bookingId}`, leadPassenger: "", travelDate: "2026-12-16", nights: 7, travellers: 2, title: "Tenerife", destination: null,
        operatorName: null, operatorLogoUrl: null, haysRef: "H", supplierRef: "",
        checks: { checkIn: false, ticketsInHouse: true, passportInfo: true, ticketsPickUp: false, completed: false, fullyPaid: false },
        lastChange: null, finalBalanceDate: "2026-12-30", effectiveDue: "2026-12-30", paidVia: null, owing: true, dueNow: false,
      }) as never;
    vi.mocked(departuresService.briefRows).mockResolvedValue([dep("mine"), dep("theirs")]);
    vi.mocked(daily.getBookingAgents).mockResolvedValue([
      { bookingId: "mine", agentId: "u-sam", agentName: "Sam", branchId: null },
      { bookingId: "theirs", agentId: "u-ann", agentName: "Ann", branchId: null },
    ]);
    vi.mocked(balancesRepository.listPage).mockResolvedValue({
      rows: [
        {
          bookingId: "p1", transactionId: "t", clientId: "c", orgId: "o1", branchId: null, isLive: true, firstName: "Ben", surename: "Thornton", destination: "New York", haysRef: "HAY1",
          passengers: 2, agentId: "u-sam", agentName: "Sam", travelDate: "2026-12-30", createdDay: null, defaultDue: "2026-12-05", overrideDue: null, effectiveDue: "2026-12-05",
          daysToDue: -9, daysToTravel: 16, totalPence: 100000, paidPence: 40000, walletPence: 0, legacyTick: false, legacyTickByName: null, legacyTickAt: null, cycle: 0, sentInCycle: 0,
          shopPhone: null, orgName: null,
        },
      ],
      total: 1,
    });
    const out = await svc.getBrief(admin, "u-sam", "today", NOW);
    expect(out.departures.map((d) => d.bookingId)).toEqual(["mine"]);
    expect(out.payments).toEqual([expect.objectContaining({ bookingId: "p1", amount: 600, daysOverdue: 9 })]);
    expect(balancesRepository.listPage).toHaveBeenCalledWith({ orgId: "o1", branchId: null }, "2026-12-14", expect.objectContaining({ agentId: "u-sam", filter: "all" }));
  });

  it("returns an empty note when none is saved, and the saved one otherwise", async () => {
    expect((await svc.getBrief(admin, "u-sam", "today", NOW)).note).toEqual({ body: "", updatedAt: null, updatedByName: null });
    vi.mocked(repo.getNote).mockResolvedValue({ body: "Agreed a follow up", updatedAt: new Date("2026-12-14T10:00:00Z"), updatedByName: "Tina" });
    expect((await svc.getBrief(admin, "u-sam", "today", NOW)).note).toEqual({ body: "Agreed a follow up", updatedAt: "2026-12-14T10:00:00.000Z", updatedByName: "Tina" });
  });
});

describe("notes", () => {
  it("saves the note for the person in the agency and logs who and whom, never the text", async () => {
    vi.mocked(repo.getNote).mockResolvedValue({ body: "private words", updatedAt: new Date("2026-12-14T10:00:00Z"), updatedByName: "Tina" });
    const out = await svc.saveNote(admin, "u-sam", "private words");
    expect(repo.upsertNote).toHaveBeenCalledWith("o1", "u-sam", "private words", "u-admin");
    expect(out.body).toBe("private words");
    expect(activityLogService.recordEntity).toHaveBeenCalledTimes(1);
    const logged = JSON.stringify(vi.mocked(activityLogService.recordEntity).mock.calls[0]);
    expect(logged).toContain("agent_brief.note_update");
    expect(logged).not.toContain("private words");
  });

  it("reads the note of a member", async () => {
    expect(await svc.getNote(admin, "u-sam")).toEqual({ body: "", updatedAt: null, updatedByName: null });
    expect(repo.getNote).toHaveBeenCalledWith("o1", "u-sam");
  });
});
