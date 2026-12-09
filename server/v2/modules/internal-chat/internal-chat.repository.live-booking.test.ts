import { describe, it, beforeEach, vi } from "vitest";

vi.mock("../../config/database", async () => {
  const m = await import("../../test/capture-db");
  return { db: m.captureDb };
});

import { internalChatAnalyticsRepository } from "./internal-chat-analytics.repository";
import { internalChatClientsRepository } from "./internal-chat-clients.repository";
import { resetCapture } from "../../test/capture-db";
import { expectLiveBookingRule } from "../../test/live-booking-assertions";

beforeEach(() => resetCapture());

describe("internal-chat booking counts use the live-booking rule", () => {
  it("analytics pipeline stats: bookings created in the window", async () => {
    await internalChatAnalyticsRepository
      .getPipelineStats({
        resolvedScope: { level: "org", orgId: "o1" },
        from: new Date("2026-10-01"),
        to: new Date("2026-11-01"),
      })
      .catch(() => undefined);
    expectLiveBookingRule(1);
  });

  it("a client's pipeline counts: booking count", async () => {
    await internalChatClientsRepository.getClientPipelineCounts("c1", "o1").catch(() => undefined);
    expectLiveBookingRule(1);
  });
});
