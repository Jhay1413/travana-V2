import { describe, it, expect } from "vitest";
import { listActivityValidator, optionsActivityValidator, parseListQuery } from "./activity-log.validator";

const ok = (query: Record<string, unknown>) => listActivityValidator.safeParse({ query });

describe("activity log validator", () => {
  it("accepts an empty query and fills the paging defaults", () => {
    expect(ok({}).success).toBe(true);
    expect(parseListQuery({})).toMatchObject({ page: 1, pageSize: 25 });
  });
  it("coerces page and pageSize and caps pageSize at 100", () => {
    expect(parseListQuery({ page: "3", pageSize: "100" })).toMatchObject({ page: 3, pageSize: 100 });
    expect(ok({ pageSize: "101" }).success).toBe(false);
    expect(ok({ pageSize: "0" }).success).toBe(false);
    expect(ok({ page: "0" }).success).toBe(false);
  });
  it("only takes real dates, a known category and a uuid agency", () => {
    expect(ok({ from: "2026-12-01", to: "2026-12-07" }).success).toBe(true);
    expect(ok({ from: "01/12/2026" }).success).toBe(false);
    expect(ok({ category: "Clients" }).success).toBe(true);
    expect(ok({ category: "Bogus" }).success).toBe(false);
    expect(ok({ orgId: "not-a-uuid" }).success).toBe(false);
    expect(optionsActivityValidator.safeParse({ query: { orgId: "not-a-uuid" } }).success).toBe(false);
  });
  it("limits the search text length", () => {
    expect(ok({ q: "x".repeat(101) }).success).toBe(false);
  });
});
