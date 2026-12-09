import { describe, it, expect, beforeEach, vi } from "vitest";

vi.mock("../../config/database", async () => {
  const m = await import("../../test/capture-db");
  return { db: m.captureDb };
});
vi.mock("../user-org-roles/user-org-roles.repository", () => ({
  userOrgRolesRepository: { findSuspendedUserIds: vi.fn().mockResolvedValue(new Set()) },
}));

import { revenueRepository } from "./revenue.repository";
import { resetCapture, renderWhere, whereCalls } from "../../test/capture-db";
import { expectLiveBookingRule } from "../../test/live-booking-assertions";

beforeEach(() => resetCapture());

describe("revenue (forwards report) booking figures use the live-booking rule", () => {
  it("forwards for a month: bookings and the month's upsells (org scope)", async () => {
    await revenueRepository.getForwardsForMonth(2026, 10, "o1").catch(() => undefined);
    expectLiveBookingRule(2);
  });

  it("forwards for a month at platform scope still joins the deal so test deals are excluded", async () => {
    await revenueRepository.getForwardsForMonth(2026, 10, null).catch(() => undefined);
    expectLiveBookingRule(2);
  });

  it("forwards with ids, booking list, upsell details, agent performance, totals", async () => {
    await revenueRepository.getForwardsWithIdsForMonth(2026, 10, "o1").catch(() => undefined);
    await revenueRepository.getBookingsForMonth(2026, 10, "o1").catch(() => undefined);
    await revenueRepository.getUpsellDetailsForCalendarMonth(2026, 10, "o1").catch(() => undefined);
    await revenueRepository.getAgentPerformance("o1").catch(() => undefined);
    await revenueRepository.getTotalStats("o1").catch(() => undefined);
    expectLiveBookingRule(6);
  });

  it("the deal's is_active flag is not required anywhere", async () => {
    await revenueRepository.getTotalStats("o1").catch(() => undefined);
    expect(whereCalls.length).toBeGreaterThan(0);
    for (let i = 0; i < whereCalls.length; i += 1) expect(renderWhere(i).text).not.toContain('"transaction"."is_active"');
  });
});
