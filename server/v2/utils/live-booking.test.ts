import { describe, it, expect } from "vitest";
import { PgDialect } from "drizzle-orm/pg-core";
import type { SQL } from "drizzle-orm";
import { bookingActiveCond, bookingNotLostCond, liveBookingCond, liveBookingConds, notTestDealCond } from "./live-booking";

const dialect = new PgDialect();
const render = (s: SQL) => dialect.sqlToQuery(s);

describe("notTestDealCond - the one NULL-safe 'not a test deal' condition", () => {
  it("is IS NOT TRUE, so a legacy NULL is_test counts as a real deal (never '= false')", () => {
    const text = render(notTestDealCond()).sql;
    expect(text).toBe('"transaction"."is_test" IS NOT TRUE');
    expect(text).not.toContain("= false");
  });
});

describe("liveBookingCond - the one definition of a booking that counts in a figure", () => {
  it("excludes LOST bookings but treats a NULL status as live", () => {
    const q = render(bookingNotLostCond());
    expect(q.sql).toContain('"booking_table"."booking_status" is null');
    expect(q.sql).toContain(`"booking_table"."booking_status" <> 'LOST'`);
  });

  it("excludes not-active bookings but treats a NULL is_active as active", () => {
    const q = render(bookingActiveCond);
    expect(q.sql).toBe('("booking_table"."is_active" IS NULL OR "booking_table"."is_active" = true)');
  });

  it("excludes test deals", () => {
    expect(render(liveBookingCond()).sql).toContain('"transaction"."is_test" IS NOT TRUE');
  });

  it("never looks at the deal's is_active flag, a quote's status or an enquiry's status", () => {
    const text = render(liveBookingCond()).sql;
    expect(text).not.toContain('"transaction"."is_active"');
    expect(text).not.toContain("quote_table");
    expect(text).not.toContain("enquiry_table");
  });

  it("the list form carries the same three predicates", () => {
    expect(liveBookingConds()).toHaveLength(3);
    const text = liveBookingConds().map((c) => render(c).sql).join(" AND ");
    expect(text).toContain("is_test");
    expect(text).toContain("booking_status");
    expect(text).toContain('"booking_table"."is_active"');
  });
});
