import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../../config/database", () => import("../../test/record-db"));

import { resetRecordedSql, sent } from "../../test/record-db";
import { bookingRepository } from "./booking.repository";

describe("bookingRepository.findMoneyParts query shape", () => {
  beforeEach(() => resetRecordedSql());

  it("is scoped to the agency and correlates every sub-query to the booking's own id", async () => {
    await bookingRepository.findMoneyParts("org-1", "b1");
    const [q] = sent;
    expect(q.text).toContain('"client_table"."org_id" = $2');
    // An unqualified "id" would silently compare each line item with itself.
    expect(q.text).toContain('= "booking_table"."id"');
    expect(q.text).not.toMatch(/"booking_id" = "id"/);
  });
});
