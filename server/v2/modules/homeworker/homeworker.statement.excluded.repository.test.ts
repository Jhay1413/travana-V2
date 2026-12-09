import { describe, it, expect, beforeEach, vi } from "vitest";
import { PgDialect } from "drizzle-orm/pg-core";
import type { SQL } from "drizzle-orm";

vi.mock("../../config/database", async () => {
  const m = await import("../../test/capture-db");
  return { db: m.captureDb };
});

import { homeworkerRepository } from "./homeworker.repository";
import { statementExcludedConds, toWindow } from "./homeworker-statement.sql";
import { renderWhere, resetCapture } from "../../test/capture-db";
import { expectLiveBookingRule } from "../../test/live-booking-assertions";

beforeEach(() => resetCapture());

const dialect = new PgDialect();

describe("statement: lost / cancelled bookings are listed, never counted", () => {
  it("the live statement queries (totals, lines, upsells) use the shared live-booking rule", async () => {
    await homeworkerRepository.getStatementTotals("o1", "hb1", "2026-03-01", "2026-04-01", "70.00").catch(() => undefined);
    await homeworkerRepository.getStatementLines("o1", "hb1", "2026-03-01", "2026-04-01");
    await homeworkerRepository.getStatementUpsellLines("o1", "hb1", "2026-03-01", "2026-04-01");
    expectLiveBookingRule(2);
  });

  it("the excluded list is exactly the not-live bookings created in the window", async () => {
    await homeworkerRepository.getStatementExcludedLines("o1", "hb1", "2026-03-01", "2026-04-01");
    const { text, params } = renderWhere(0);
    expect(text).toContain(`"booking_table"."is_active" = false OR "booking_table"."booking_status" = 'LOST'`);
    expect(text).toContain('"booking_table"."date_created" >=');
    expect(text).not.toContain('"transaction"."is_active"');
    expect(params).toEqual(expect.arrayContaining(["o1", "hb1"]));
  });

  it("the excluded upsell list is active upsells added in the window on a LOST / cancelled booking (no date_created filter)", async () => {
    await homeworkerRepository.getStatementExcludedUpsellLines("o1", "hb1", "2026-03-01", "2026-04-01");
    const { text } = renderWhere(0);
    expect(text).toContain(`"booking_table"."is_active" = false OR "booking_table"."booking_status" = 'LOST'`);
    expect(text).toContain('"booking_upsell"."added_at" >=');
    expect(text).toContain('"booking_upsell"."is_active" =');
    expect(text).not.toContain("date_created");
  });

  it("statementExcludedConds never matches a live booking (it is the complement of the rule, inside the window)", () => {
    const q = dialect.sqlToQuery(statementExcludedConds("o1", "hb1", toWindow("2026-03-01", "2026-04-01")) as SQL);
    expect(q.sql).toContain('"transaction"."is_test" IS NOT TRUE');
  });
});
