import { describe, it, beforeEach, vi } from "vitest";

vi.mock("../../config/database", async () => {
  const m = await import("../../test/capture-db");
  return { db: m.captureDb };
});

import { branchOverviewRepository } from "./branch-overview.repository";
import { resetCapture } from "../../test/capture-db";
import { expectLiveBookingRule, expectOpenQuoteRule } from "../../test/live-booking-assertions";

beforeEach(() => resetCapture());

const SCOPE = { orgId: "org1", branchId: "b1" };
const MONTH_START = new Date("2026-10-01");
const NOW = new Date("2026-10-15");

describe("branch-overview booking figures use the live-booking rule (lost / inactive / test out, NULL in, deal flag ignored)", () => {
  it("getStats: KPI tiles, funnel bookings, trend, top destinations / resorts / operators, upsell add-ons", async () => {
    await branchOverviewRepository.getStats(SCOPE).catch(() => undefined);
    expectLiveBookingRule(8);
  });

  it("getTeamLeaderboard: per-agent bookings and upsells", async () => {
    await branchOverviewRepository.getTeamLeaderboard(SCOPE, MONTH_START, new Date("2026-11-01")).catch(() => undefined);
    expectLiveBookingRule(2);
  });

  it("getAttention: departing counts", async () => {
    await branchOverviewRepository
      .getAttention(SCOPE, MONTH_START, new Date("2026-10-08"), new Date("2026-10-31"), new Date("2026-09-17"))
      .catch(() => undefined);
    expectLiveBookingRule(2);
  });

  it("getAgentsPerformance: bookings per agent (upsells ride on the same live booking rows)", async () => {
    await branchOverviewRepository.getAgentsPerformance(SCOPE, "month").catch(() => undefined);
    expectLiveBookingRule(1);
  });

  it("getTourOperatorBreakdown: bookings and upsells per operator", async () => {
    await branchOverviewRepository.getTourOperatorBreakdown(SCOPE, MONTH_START, NOW).catch(() => undefined);
    expectLiveBookingRule(2);
  });

  it("open quotes and stale quotes exclude quotes on a deal that already has a live booking", async () => {
    await branchOverviewRepository.getStats(SCOPE).catch(() => undefined);
    await branchOverviewRepository
      .getAttention(SCOPE, MONTH_START, new Date("2026-10-08"), new Date("2026-10-31"), new Date("2026-09-17"))
      .catch(() => undefined);
    expectOpenQuoteRule(2);
  });
});
