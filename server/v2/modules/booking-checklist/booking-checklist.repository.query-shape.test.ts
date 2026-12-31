import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../../config/database", () => import("../../test/record-db"));

import { LINE_ITEM_SUBQUERY, resetRecordedSql, sent, timesIn } from "../../test/record-db";
import { bookingChecklistRepository } from "./booking-checklist.repository";

describe("bookingChecklistRepository query shape", () => {
  beforeEach(() => resetRecordedSql());

  it("findFacts computes total and paid once per booking", async () => {
    await bookingChecklistRepository.findById("b1");
    const [q] = sent;
    expect(q.text).toContain("OFFSET 0) AS money on true");
    expect(timesIn(q.text, LINE_ITEM_SUBQUERY)).toBe(1);
    expect(timesIn(q.text, 'FROM "booking_payments"')).toBe(1);
  });
});
