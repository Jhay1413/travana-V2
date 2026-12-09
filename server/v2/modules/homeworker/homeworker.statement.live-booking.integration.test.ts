import { describe, it, expect, beforeAll } from "vitest";
import { homeworkerRepository } from "./homeworker.repository";
import { LIVE_EXPECTED, seedLiveBookingScenario, type LiveBookingFixture } from "../../test/live-booking-fixture";
import { db } from "../../config/database";
import { transaction } from "@shared/schema";
import { eq } from "drizzle-orm";
import { makeBranch } from "../../test/factories";

// The seeded deals are put on one homeworker branch; the statement window covers all of the seeded rows.
let fx: LiveBookingFixture;
let branchId: string;

beforeAll(async () => {
  fx = await seedLiveBookingScenario();
  const branch = await makeBranch(fx.orgId, { branchType: "homeworker" });
  branchId = branch.id;
  await db.update(transaction).set({ branch_id: branchId }).where(eq(transaction.org_id, fx.orgId));
});

describe("homeworker statement: live bookings only; lost and cancelled are listed, not counted", () => {
  const FROM = "2020-01-01";
  const TO = "2100-01-01";

  it("totals: LOST / cancelled / test out; NULL is_active, an inactive deal and a lost-quote deal in", async () => {
    const t = await homeworkerRepository.getStatementTotals(fx.orgId, branchId, FROM, TO, "50.00");
    expect(t.bookingCount).toBe(LIVE_EXPECTED.bookings);
    // booking nets (commission - discounts - service charge) + live upsells; lost / cancelled upsells (500, 900) are out.
    expect(Number(t.gross)).toBe(LIVE_EXPECTED.profit);
  });

  it("the excluded list holds the LOST booking (reason lost) and the cancelled one (reason cancelled), and not the test deal", async () => {
    const rows = await homeworkerRepository.getStatementExcludedLines(fx.orgId, branchId, FROM, TO);
    expect(rows.map((r) => r.reason).sort()).toEqual(["cancelled", "lost"]);
    expect(rows.every((r) => r.type === "booking")).toBe(true);
    expect(rows.map((r) => Number(r.net)).sort((a, b) => a - b)).toEqual([1000, 2000]);
  });

  it("the excluded upsell list holds the upsells (500 and 900) of the lost and the cancelled booking", async () => {
    const rows = await homeworkerRepository.getStatementExcludedUpsellLines(fx.orgId, branchId, FROM, TO);
    expect(rows.every((r) => r.type === "upsell")).toBe(true);
    expect(rows.map((r) => Number(r.net)).sort((a, b) => a - b)).toEqual([500, 900]);
  });

  it("a deal with a NULL is_test (legacy row) is counted in the statement, not treated as a test deal", async () => {
    const t = await homeworkerRepository.getStatementTotals(fx.orgId, branchId, FROM, TO, "50.00");
    expect(Number(t.gross)).toBe(LIVE_EXPECTED.profit); // includes the NULL-is_test booking (commission 6)
  });
});
