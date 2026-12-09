import { describe, it, expect, beforeAll, vi } from "vitest";

const roles = vi.hoisted(() => ({ agentIds: [] as string[] }));
vi.mock("../user-org-roles/user-org-roles.repository", () => ({
  userOrgRolesRepository: {
    findSalesAgentUserIds: vi.fn(async () => roles.agentIds),
    findSuspendedUserIds: vi.fn(async () => new Set<string>()),
  },
}));

import { branchOverviewRepository } from "./branch-overview.repository";
import { LIVE_EXPECTED, seedLiveBookingScenario, type LiveBookingFixture } from "../../test/live-booking-fixture";

let fx: LiveBookingFixture;

beforeAll(async () => {
  fx = await seedLiveBookingScenario();
  roles.agentIds = [fx.userId];
});

describe("branch-overview booking figures count live bookings only", () => {
  it("team leaderboard: the agent's bookings and commission (package + upsell) are live-only", async () => {
    const scope = { orgId: fx.orgId, branchId: null };
    const rows = await branchOverviewRepository.getTeamLeaderboard(scope, new Date("2020-01-01"), new Date("2100-01-01"));
    expect(rows).toHaveLength(1);
    expect(rows[0].bookings).toBe(LIVE_EXPECTED.bookings);
    expect(rows[0].commission).toBe(LIVE_EXPECTED.profit);
  });
});
