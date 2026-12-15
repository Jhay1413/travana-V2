import { describe, it, expect } from "vitest";
import { listChangesValidator, stampsValidator } from "./catalogue-history.validator";

describe("listChangesValidator", () => {
  it("defaults to page 1 of 25", () => {
    const r = listChangesValidator.parse({ query: {} });
    expect(r.query.page).toBe(1);
    expect(r.query.pageSize).toBe(25);
  });
  it("coerces numbers and accepts every filter", () => {
    const r = listChangesValidator.parse({
      query: { page: "2", pageSize: "100", tableKey: "resorts", action: "update", orgId: "0b8f5b52-5d7d-4b6a-9e0e-1c2f3a4b5c6d", dateFrom: "2026-12-01", dateTo: "2026-12-15", search: "Sol" },
    });
    expect(r.query).toMatchObject({ page: 2, pageSize: 100, tableKey: "resorts", action: "update" });
  });
  it.each([
    [{ pageSize: "101" }],
    [{ page: "0" }],
    [{ action: "remove" }],
    [{ tableKey: "tour-operators" }],
    [{ orgId: "nope" }],
    [{ dateFrom: "15/12/2026" }],
  ])("rejects %j", (query) => {
    expect(listChangesValidator.safeParse({ query }).success).toBe(false);
  });
});

describe("stampsValidator", () => {
  it("needs a known table and ids", () => {
    expect(stampsValidator.safeParse({ query: { tableKey: "parks", ids: "a,b" } }).success).toBe(true);
    expect(stampsValidator.safeParse({ query: { tableKey: "parks" } }).success).toBe(false);
    expect(stampsValidator.safeParse({ query: { tableKey: "tour-operators", ids: "a" } }).success).toBe(false);
  });
});
