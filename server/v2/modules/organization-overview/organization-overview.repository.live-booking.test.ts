import { describe, it, beforeEach, vi } from "vitest";

vi.mock("../../config/database", async () => {
  const m = await import("../../test/capture-db");
  return { db: m.captureDb };
});
vi.mock("../user-org-roles/user-org-roles.repository", () => ({
  userOrgRolesRepository: {
    findSalesAgentUserIds: vi.fn().mockResolvedValue([]),
    findHomeworkerUserIds: vi.fn().mockResolvedValue([]),
    findSuspendedUserIds: vi.fn().mockResolvedValue(new Set()),
  },
}));

import { organizationOverviewRepository } from "./organization-overview.repository";
import { resetCapture, setRows } from "../../test/capture-db";

const BRANCH_ROW = { id: "b1", name: "Shop", code: null, isActive: true, branchType: "shop", profitSharePercent: null, ownerUserId: null };
import { expectLiveBookingRule, expectOpenQuoteRule } from "../../test/live-booking-assertions";

beforeEach(() => resetCapture());

// A LOST booking, a not-active booking and a test deal are out of every booking figure; a NULL is_active
// counts; a live booking on an INACTIVE deal (a lost quote switched the deal off) still counts. The
// "booked once even with a lost quote on the deal" case is SQL-row level: see the integration test.
describe("organization-overview booking figures use the live-booking rule", () => {
  it("getStats: KPI tiles, funnel + close bookings, trend, upsell trend, top destinations / resorts / operators, upsell add-ons", async () => {
    await organizationOverviewRepository.getStats("o1").catch(() => undefined);
    expectLiveBookingRule(12);
  });

  it("getBranchLeaderboard: branch bookings and upsells", async () => {
    setRows([BRANCH_ROW]);
    await organizationOverviewRepository.getBranchLeaderboard("o1", new Date("2026-10-01"), new Date("2026-11-01"), new Date("2026-10-15")).catch(() => undefined);
    expectLiveBookingRule(2);
  });

  it("getAttention: departing counts", async () => {
    await organizationOverviewRepository
      .getAttention("o1", new Date("2026-10-01"), new Date("2026-10-08"), new Date("2026-10-31"), new Date("2026-09-17"))
      .catch(() => undefined);
    expectLiveBookingRule(2);
  });

  it("getAgentsPerformance: bookings and upsells per agent", async () => {
    await organizationOverviewRepository.getAgentsPerformance("o1", "month").catch(() => undefined);
    expectLiveBookingRule(2);
  });

  it("getBranchesPerformance: bookings per branch", async () => {
    setRows([BRANCH_ROW]);
    await organizationOverviewRepository.getBranchesPerformance("o1", "month").catch(() => undefined);
    expectLiveBookingRule(1);
  });

  it("getTourOperatorBreakdown: bookings and upsells per operator", async () => {
    await organizationOverviewRepository.getTourOperatorBreakdown("o1", new Date("2026-10-01"), new Date("2026-10-15")).catch(() => undefined);
    expectLiveBookingRule(2);
  });

  it("team reads: headline, per-agent totals, booking counts, monthly profit", async () => {
    const w = { from: new Date("2026-10-01"), to: new Date("2026-10-15") };
    await organizationOverviewRepository
      .getHeadlineTotals("o1", { today: w, todayPrev: w, week: w, weekPrev: w, month: w, monthPrev: w, prevFullMonth: w })
      .catch(() => undefined);
    await organizationOverviewRepository.getAgentPeriodTotals("o1", { today: w, week: w, month: w }).catch(() => undefined);
    await organizationOverviewRepository.getAgentBookingCounts("o1", w).catch(() => undefined);
    await organizationOverviewRepository.getMonthlyProfit("o1", w).catch(() => undefined);
    expectLiveBookingRule(5);
  });

  it("open quotes / stale quotes / open deals exclude quotes on a deal that already has a live booking", async () => {
    await organizationOverviewRepository.getStats("o1").catch(() => undefined);
    await organizationOverviewRepository.getOpenDealCounts("o1").catch(() => undefined);
    expectOpenQuoteRule(3);
  });
});
