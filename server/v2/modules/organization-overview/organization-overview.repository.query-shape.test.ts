import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../../config/database", () => import("../../test/record-db"));
vi.mock("../user-org-roles/user-org-roles.repository", () => ({
  userOrgRolesRepository: {
    findSalesAgentUserIds: vi.fn().mockResolvedValue([]),
    findHomeworkerUserIds: vi.fn().mockResolvedValue([]),
    findSuspendedUserIds: vi.fn().mockResolvedValue(new Set()),
  },
}));

import { LINE_ITEM_SUBQUERY, answers, resetRecordedSql, sent, timesIn } from "../../test/record-db";
import { organizationOverviewRepository as repo } from "./organization-overview.repository";

const W = { from: new Date("2026-10-01T00:00:00Z"), to: new Date("2026-10-15T00:00:00Z") };

/** The statement that reads several windows: commission and upsells must not be written out once per window. */
function windowStatement(): string {
  const q = sent.find((s) => s.text.includes("AS booking_money"));
  expect(q).toBeDefined();
  return q?.text ?? "";
}

describe("organization overview: commission and upsells are read once per booking", () => {
  beforeEach(() => resetRecordedSql());

  it.each([
    ["getHeadlineTotals", () => repo.getHeadlineTotals("o1", { today: W, todayPrev: W, week: W, weekPrev: W, month: W, monthPrev: W, prevFullMonth: W })],
    ["getWindowTotals", () => repo.getWindowTotals("o1", { day: W, dayPrev: W, last7: W, month: W })],
    ["getAgentPeriodTotals", () => repo.getAgentPeriodTotals("o1", { today: W, week: W, month: W })],
    ["getStats", () => repo.getStats("o1")],
    ["getBranchesPerformance", () => repo.getBranchesPerformance("o1", "month")],
  ])("%s", async (_name, run) => {
    answers.push({ match: /from "branches"/, rows: [["b1", "Shop", null, "shop"]] });
    await run().catch(() => undefined);
    const text = windowStatement();
    expect(timesIn(text, LINE_ITEM_SUBQUERY)).toBe(1);
    // the upsell lateral; getHeadline/WindowTotals also test "touched since" with one EXISTS in the WHERE
    expect(timesIn(text, "SELECT SUM(CAST(\"booking_upsell\"")).toBeLessThanOrEqual(1);
    expect(timesIn(text, "AS upsell_money")).toBe(1);
  });

  it("getAgentsPerformance reads commission once", async () => {
    await repo.getAgentsPerformance("o1", "month").catch(() => undefined);
    expect(timesIn(windowStatement(), LINE_ITEM_SUBQUERY)).toBe(1);
  });
});
