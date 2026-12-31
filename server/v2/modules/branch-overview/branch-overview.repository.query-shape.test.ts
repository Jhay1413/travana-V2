import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../../config/database", () => import("../../test/record-db"));

import { LINE_ITEM_SUBQUERY, resetRecordedSql, sent, timesIn } from "../../test/record-db";
import { branchOverviewRepository as repo } from "./branch-overview.repository";
import type { Scope } from "../../utils/scope";

const scope: Scope = {
  orgId: "o1", branchId: "b1", orgRole: "org_admin", orgRoles: ["org_admin"],
  userId: "u1", branchType: null, ownsHomeworkerBranch: false,
};

describe("branch overview: commission and upsells are read once per booking", () => {
  beforeEach(() => resetRecordedSql());

  it.each([
    ["getStats", () => repo.getStats({ orgId: "o1", branchId: "b1" })],
    ["getAgentsPerformance", () => repo.getAgentsPerformance(scope, "month")],
  ])("%s", async (_name, run) => {
    await run().catch(() => undefined);
    const text = sent.find((s) => s.text.includes("AS booking_money"))?.text ?? "";
    expect(timesIn(text, LINE_ITEM_SUBQUERY)).toBe(1);
    expect(timesIn(text, 'FROM "booking_upsell"')).toBe(1);
  });
});
