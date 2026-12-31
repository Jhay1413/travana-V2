import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../../config/database", () => import("../../test/record-db"));

import { LINE_ITEM_SUBQUERY, resetRecordedSql, sent, timesIn } from "../../test/record-db";
import { forwardsRepository } from "./forwards.repository";

/** Booking extras (in the paid rule) and line-item commission each read the line items once. */
const ONCE_FOR_PAID_AND_ONCE_FOR_COMMISSION = 2;

describe("forwardsRepository query shape", () => {
  beforeEach(() => resetRecordedSql());

  it("getMonthlyTotals keeps the per-booking table from being flattened into the SUMs", async () => {
    await forwardsRepository.getMonthlyTotals("o1", "2026-01-01", "2026-12-31");
    const [q] = sent;
    const match = /limit \$(\d+)\) "per"/.exec(q.text);
    expect(match).not.toBeNull();
    expect(q.params[Number(match?.[1]) - 1]).toBe(2_147_483_647);
    expect(timesIn(q.text, LINE_ITEM_SUBQUERY)).toBe(ONCE_FOR_PAID_AND_ONCE_FOR_COMMISSION);
    expect(timesIn(q.text, 'FROM "booking_payments"')).toBe(1);
  });

  it("listBookings computes total and paid once per row", async () => {
    await forwardsRepository.listBookings("o1", "2026-01-01", "2026-12-31");
    const [q] = sent;
    expect(q.text).toContain("OFFSET 0) AS money on true");
    expect(timesIn(q.text, LINE_ITEM_SUBQUERY)).toBe(ONCE_FOR_PAID_AND_ONCE_FOR_COMMISSION);
    expect(timesIn(q.text, 'FROM "booking_payments"')).toBe(1);
  });
});
