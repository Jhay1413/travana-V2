import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../../config/database", () => import("../../test/record-db"));

import { LINE_ITEM_SUBQUERY, resetRecordedSql, sent, timesIn } from "../../test/record-db";
import { departuresRepository } from "./departures.repository";

const scope = { orgId: "o1", branchId: null };
const range = { ...scope, fromYmd: "2026-12-30", toExclYmd: null };

/** Written out per use of the paid rules, the money subqueries made these queries JIT compile for many seconds. */
describe("departuresRepository: the money of a booking is computed once per row", () => {
  beforeEach(() => resetRecordedSql());

  it.each([
    ["listRows", () => departuresRepository.listRows(range)],
    ["listBriefRows", () => departuresRepository.listBriefRows({ ...range, toExclYmd: "2027-01-06", balanceDueByYmd: "2027-01-03" })],
    ["findTicketsPage", () => departuresRepository.findTicketsPage({ ...scope, todayYmd: "2026-12-30", q: null, limit: 25, offset: 0, show: "todo", operator: null })],
    ["listBalanceCandidates", () => departuresRepository.listBalanceCandidates(range)],
    ["findFacets", () => departuresRepository.findFacets({ ...scope, todayYmd: "2026-12-30" })],
  ])("%s", async (_name, run) => {
    await run();
    const [main] = sent;
    expect(main.text).toContain("AS total_pence");
    expect(main.text).toContain("OFFSET 0) AS money on true");
    expect(timesIn(main.text, LINE_ITEM_SUBQUERY)).toBe(1);
    expect(timesIn(main.text, 'FROM "booking_payments"')).toBe(1);
  });
});
