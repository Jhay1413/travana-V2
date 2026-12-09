import { describe, it, expect, beforeAll } from "vitest";
import { agentProfileRepository } from "./agent-profile.repository";
import { LIVE_EXPECTED, seedLiveBookingScenario, type LiveBookingFixture } from "../../test/live-booking-fixture";

let fx: LiveBookingFixture;

beforeAll(async () => {
  fx = await seedLiveBookingScenario();
});

describe("agent-profile booking figures count live bookings only", () => {
  it("lifetime profit: live-only package + upsell commission", async () => {
    expect(await agentProfileRepository.getLifetimeProfit({ orgId: fx.orgId, userId: fx.userId })).toBe(LIVE_EXPECTED.profit);
  });

  it("window totals: live-only bookings and profit", async () => {
    const totals = await agentProfileRepository.getWindowTotals(
      { orgId: fx.orgId, userId: fx.userId },
      { from: new Date("2020-01-01T00:00:00Z"), to: new Date("2100-01-01T00:00:00Z") },
    );
    expect(totals.bookings).toBe(LIVE_EXPECTED.bookings);
    expect(totals.profit).toBe(LIVE_EXPECTED.profit);
  });
});
