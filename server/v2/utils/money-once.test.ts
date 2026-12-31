import { describe, expect, it } from "vitest";
import { PgDialect } from "drizzle-orm/pg-core";
import { commissionOnce, upsellsOnce } from "./money-once";

const dialect = new PgDialect();
const A = new Date("2026-10-01T00:00:00Z");
const B = new Date("2026-11-01T00:00:00Z");

describe("commissionOnce", () => {
  it("is a lateral subquery Postgres cannot flatten", () => {
    const { sql: text } = dialect.sqlToQuery(commissionOnce().join);
    expect(text.startsWith("LATERAL (SELECT ")).toBe(true);
    expect(text).toContain("AS commission OFFSET 0) AS booking_money");
  });
});

describe("upsellsOnce", () => {
  it("reads the booking's active upsells once, one commission and sales column per half-open window", () => {
    const money = upsellsOnce({ day: { start: A, end: B }, since: { start: B } });
    const { sql: text, params } = dialect.sqlToQuery(money.join);
    expect(text.split('FROM "booking_upsell"')).toHaveLength(2);
    expect(text).toContain('"booking_upsell"."is_active" = true');
    expect(text).toContain('FILTER (WHERE "booking_upsell"."added_at" >= $1 AND "booking_upsell"."added_at" < $2) AS commission_0');
    expect(text).toContain('FILTER (WHERE "booking_upsell"."added_at" >= $5) AS commission_1');
    expect(params).toEqual([A.toISOString(), B.toISOString(), A.toISOString(), B.toISOString(), B.toISOString(), B.toISOString()]);
    expect(dialect.sqlToQuery(money.commission("since")).sql).toBe("upsell_money.commission_1");
    expect(dialect.sqlToQuery(money.sales("day")).sql).toBe("upsell_money.sales_0");
  });
});
