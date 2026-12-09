import { describe, it, expect, beforeAll, vi } from "vitest";

vi.mock("../user-org-roles/user-org-roles.repository", () => ({
  userOrgRolesRepository: {
    findSocialOnlyUserIds: vi.fn(async () => []),
    findSuspendedUserIds: vi.fn(async () => new Set<string>()),
  },
}));

import { reportsRepository } from "./reports.repository";
import { LIVE_EXPECTED, seedLiveBookingScenario, type LiveBookingFixture } from "../../test/live-booking-fixture";

let fx: LiveBookingFixture;

beforeAll(async () => {
  fx = await seedLiveBookingScenario();
});

describe("reports booking figures count live bookings only", () => {
  it("sales report totals: LOST / not-active / test out; NULL is_active, inactive deal, lost-quote deal in (once)", async () => {
    const report = await reportsRepository.getSales({
      orgId: fx.orgId,
      branchId: null,
      from: new Date("2020-01-01"),
      to: new Date("2100-01-01"),
    });
    expect(report.totals.bookings).toBe(LIVE_EXPECTED.bookings);
    expect(report.totals.commission).toBe(LIVE_EXPECTED.packageCommission);
  });
});
