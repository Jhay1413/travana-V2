import { describe, it, beforeEach, vi } from "vitest";

vi.mock("../../config/database", async () => {
  const m = await import("../../test/capture-db");
  return { db: m.captureDb };
});
vi.mock("../user-org-roles/user-org-roles.repository", () => ({
  userOrgRolesRepository: {
    findSocialOnlyUserIds: vi.fn().mockResolvedValue([]),
    findSuspendedUserIds: vi.fn().mockResolvedValue(new Set()),
  },
}));

import { reportsRepository } from "./reports.repository";
import { resetCapture } from "../../test/capture-db";
import { expectLiveBookingRule } from "../../test/live-booking-assertions";

beforeEach(() => resetCapture());

const range = { orgId: "org1", branchId: "b1", from: new Date("2026-01-01"), to: new Date("2026-02-01") };

describe("reports booking figures use the live-booking rule", () => {
  it("sales report: totals, monthly, by agent", async () => {
    await reportsRepository.getSales(range).catch(() => undefined);
    expectLiveBookingRule(3);
  });

  it("agent performance: bookings per agent", async () => {
    await reportsRepository.getAgentPerformance(range).catch(() => undefined);
    expectLiveBookingRule(1);
  });

  it("lead-source report: bookings per source", async () => {
    await reportsRepository.getLeadSource(range).catch(() => undefined);
    expectLiveBookingRule(1);
  });

  it("targets vs actuals: monthly and per-agent actuals", async () => {
    await reportsRepository.getTargetsVsActuals(2026, { orgId: "org1", branchId: "b1" }).catch(() => undefined);
    expectLiveBookingRule(2);
  });
});
