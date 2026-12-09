import { describe, it, beforeEach, vi } from "vitest";

vi.mock("../../config/database", async () => {
  const m = await import("../../test/capture-db");
  return { db: m.captureDb };
});
vi.mock("../user-org-roles/user-org-roles.repository", () => ({
  userOrgRolesRepository: { findSuspendedUserIds: vi.fn().mockResolvedValue(new Set()) },
}));

import { dashboardRepository } from "./dashboard.repository";
import { resetCapture } from "../../test/capture-db";
import { expectLiveBookingRule, expectOpenQuoteRule } from "../../test/live-booking-assertions";

beforeEach(() => resetCapture());

const WINDOWS = {
  todayStart: new Date("2026-10-15"),
  weekStart: new Date("2026-10-12"),
  monthStart: new Date("2026-10-01"),
  monthEnd: new Date("2026-11-01"),
};

describe("dashboard booking figures use the live-booking rule", () => {
  it("getAgentStats: the agent's own bookings and upsells (a booking on a deal a lost quote switched off still counts)", async () => {
    await dashboardRepository.getAgentStats("u1", WINDOWS).catch(() => undefined);
    expectLiveBookingRule(2);
  });

  it("getMyProfit: booking commission and upsell commission", async () => {
    await dashboardRepository.getMyProfit("u1", WINDOWS);
    expectLiveBookingRule(2);
  });

  it("getAdminOverviewStats: profit tiles, month count, per-agent bookings and upsells (org and platform scope)", async () => {
    await dashboardRepository.getAdminOverviewStats("o1").catch(() => undefined);
    expectLiveBookingRule(5);
    resetCapture();
    await dashboardRepository.getAdminOverviewStats(null).catch(() => undefined);
    expectLiveBookingRule(5);
  });

  it("open quote values exclude quotes on a deal that already has a live booking (agent stats and admin overview)", async () => {
    await dashboardRepository.getAgentStats("u1", WINDOWS).catch(() => undefined);
    await dashboardRepository.getAdminOverviewStats("o1").catch(() => undefined);
    expectOpenQuoteRule(2);
  });
});
