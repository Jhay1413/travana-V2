import { describe, it, expect, beforeAll } from "vitest";
import { revenueRepository } from "./revenue.repository";
import { LIVE_EXPECTED, seedLiveBookingScenario, type LiveBookingFixture } from "../../test/live-booking-fixture";

let fx: LiveBookingFixture;

beforeAll(async () => {
  fx = await seedLiveBookingScenario();
});

describe("revenue (forwards report) figures count live bookings only", () => {
  it("total stats over upcoming departures: LOST / not-active / test deals out; NULL is_active and an inactive deal in", async () => {
    const stats = await revenueRepository.getTotalStats(fx.orgId);
    expect(stats.totalDeals).toBe(LIVE_EXPECTED.bookings);
    expect(stats.totalCommission).toBe(LIVE_EXPECTED.packageCommission);
  });

  it("agent performance lists the one agent with the live-only deal count", async () => {
    const rows = await revenueRepository.getAgentPerformance(fx.orgId);
    expect(rows).toHaveLength(1);
    expect(rows[0].dealCount).toBe(LIVE_EXPECTED.bookings);
  });

  it("the month's upsells count only on live bookings", async () => {
    const now = new Date();
    const { totalCommission } = await revenueRepository.getUpsellsForCalendarMonth(now.getFullYear(), now.getMonth() + 1, fx.orgId);
    expect(totalCommission).toBe(LIVE_EXPECTED.upsellCommission);
  });
});
