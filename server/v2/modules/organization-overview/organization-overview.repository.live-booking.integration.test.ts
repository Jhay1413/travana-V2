import { describe, it, expect, beforeAll } from "vitest";
import { organizationOverviewRepository } from "./organization-overview.repository";
import { LIVE_EXPECTED, seedLiveBookingScenario, type LiveBookingFixture } from "../../test/live-booking-fixture";

let fx: LiveBookingFixture;
const RANGE = { from: new Date("2020-01-01T00:00:00Z"), to: new Date("2100-01-01T00:00:00Z") };

beforeAll(async () => {
  fx = await seedLiveBookingScenario();
});

describe("organization-overview booking figures count live bookings only", () => {
  it("per-agent booking counts: LOST / not-active / test out; NULL is_active, inactive deal and lost-quote deal counted once", async () => {
    const rows = await organizationOverviewRepository.getAgentBookingCounts(fx.orgId, RANGE);
    expect(rows).toEqual([{ agentId: fx.userId, bookings: LIVE_EXPECTED.bookings }]);
  });

  it("monthly profit: booking commission and upsell commission of live bookings only", async () => {
    const rows = await organizationOverviewRepository.getMonthlyProfit(fx.orgId, RANGE);
    const bookings = rows.reduce((n, r) => n + r.bookings, 0);
    const commission = rows.reduce((n, r) => n + r.commission, 0);
    expect(bookings).toBe(LIVE_EXPECTED.bookings);
    expect(commission).toBe(LIVE_EXPECTED.profit);
  });

  it("headline totals and per-agent totals agree with the live-only figures", async () => {
    const w = RANGE;
    const head = await organizationOverviewRepository.getHeadlineTotals(fx.orgId, {
      today: w, todayPrev: w, week: w, weekPrev: w, month: w, monthPrev: w, prevFullMonth: w,
    });
    expect(head.month.bookings).toBe(LIVE_EXPECTED.bookings);
    expect(head.month.profit).toBe(LIVE_EXPECTED.profit);

    const [agent] = await organizationOverviewRepository.getAgentPeriodTotals(fx.orgId, { today: w, week: w, month: w });
    expect(agent.month.bookings).toBe(LIVE_EXPECTED.bookings);
    expect(agent.month.profit).toBe(LIVE_EXPECTED.profit);
  });

  it("getStats KPI month bookings count live bookings only", async () => {
    const stats = await organizationOverviewRepository.getStats(fx.orgId);
    expect(stats.kpis.monthBookingsCount).toBe(LIVE_EXPECTED.bookings);
  });
});
