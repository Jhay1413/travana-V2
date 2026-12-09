import { describe, it, expect, beforeEach, vi } from "vitest";

vi.mock("../../config/database", async () => {
  const m = await import("../../test/capture-db");
  return { db: m.captureDb };
});

import { bookingRepository } from "./booking.repository";
import { resetCapture, renderWhere, setRows } from "../../test/capture-db";
import { expectLiveBookingRule } from "../../test/live-booking-assertions";

beforeEach(() => resetCapture());

describe("bookingRepository.countByClientId (VIP booking count)", () => {
  it("counts live bookings only: LOST / not-active / test deals out, NULL in, deal flag ignored", async () => {
    setRows([{ count: 2 }]);
    expect(await bookingRepository.countByClientId("c1")).toBe(2);
    expectLiveBookingRule(1);
    expect(renderWhere(0).params).toContain("c1");
  });
});
