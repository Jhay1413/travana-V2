import { describe, it, expect, beforeAll } from "vitest";
import { dashboardRepository } from "./dashboard.repository";
import { LIVE_EXPECTED, seedLiveBookingScenario, type LiveBookingFixture } from "../../test/live-booking-fixture";

// Seed once: the scenario (see live-booking-fixture.ts) holds a LOST booking, a not-active booking, a test deal,
// a NULL is_active booking, a booking on an INACTIVE deal and a booking whose deal also has a lost quote.
let fx: LiveBookingFixture;
const WINDOWS = {
  todayStart: new Date("2020-01-01T00:00:00Z"),
  weekStart: new Date("2020-01-01T00:00:00Z"),
  monthStart: new Date("2020-01-01T00:00:00Z"),
  monthEnd: new Date("2100-01-01T00:00:00Z"),
};

beforeAll(async () => {
  fx = await seedLiveBookingScenario();
});

describe("dashboard figures count live bookings only", () => {
  it("getAgentStats: LOST, not-active and test bookings are out; NULL is_active, an inactive deal and a lost-quote deal count once", async () => {
    const s = await dashboardRepository.getAgentStats(fx.userId, WINDOWS);
    expect(s.bookingsCount).toBe(LIVE_EXPECTED.bookings);
    expect(s.monthBookingsCount).toBe(LIVE_EXPECTED.bookings);
    expect(s.monthProfit).toBe(LIVE_EXPECTED.profit); // package + upsell, no 1000/2000/4000 and no 500/900 upsells
    expect(s.monthUpsellAmount).toBe(LIVE_EXPECTED.upsellCommission);
  });

  it("getMyProfit: the same live-only profit", async () => {
    const { profitThisMonth } = await dashboardRepository.getMyProfit(fx.userId, WINDOWS);
    expect(profitThisMonth).toBe(LIVE_EXPECTED.profit);
  });

  it("getAdminOverviewStats: month bookings and profit", async () => {
    const a = await dashboardRepository.getAdminOverviewStats(fx.orgId);
    expect(a.monthBookingsCount).toBe(LIVE_EXPECTED.bookings);
    expect(a.monthProfit).toBe(LIVE_EXPECTED.profit);
  });
});
