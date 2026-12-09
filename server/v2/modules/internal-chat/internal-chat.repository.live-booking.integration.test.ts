import { describe, it, expect, beforeAll } from "vitest";
import { internalChatAnalyticsRepository } from "./internal-chat-analytics.repository";
import { internalChatClientsRepository } from "./internal-chat-clients.repository";
import { LIVE_EXPECTED, seedLiveBookingScenario, type LiveBookingFixture } from "../../test/live-booking-fixture";

let fx: LiveBookingFixture;

beforeAll(async () => {
  fx = await seedLiveBookingScenario();
});

describe("internal-chat booking counts count live bookings only", () => {
  it("analytics pipeline stats", async () => {
    const stats = await internalChatAnalyticsRepository.getPipelineStats({
      resolvedScope: { level: "org", orgId: fx.orgId },
      from: new Date("2020-01-01"),
      to: new Date("2100-01-01"),
    });
    expect(stats.bookings).toBe(LIVE_EXPECTED.bookings);
  });

  it("a client's pipeline booking count", async () => {
    const counts = await internalChatClientsRepository.getClientPipelineCounts(fx.clientId, fx.orgId);
    expect(counts.bookings).toBe(LIVE_EXPECTED.bookings);
  });
});
