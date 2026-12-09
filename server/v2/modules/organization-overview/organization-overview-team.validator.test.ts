import { describe, it, expect } from "vitest";
import {
  headlineValidator,
  profitTrendValidator,
  teamActivityValidator,
  teamSalesExportValidator,
  teamSalesValidator,
} from "./organization-overview-team.validator";

const UUID = "5b9d7c1e-6f0a-4c3e-8d2b-1a2b3c4d5e6f";
const ok = (v: { safeParse: (x: unknown) => { success: boolean } }, query: unknown) => v.safeParse({ query }).success;

describe("branch-only validators", () => {
  it.each([headlineValidator, teamSalesValidator, teamSalesExportValidator])("accept none or a uuid, reject junk", (v) => {
    expect(ok(v, {})).toBe(true);
    expect(ok(v, { branchId: UUID })).toBe(true);
    expect(ok(v, { branchId: "nope" })).toBe(false);
  });
});

describe("profitTrendValidator", () => {
  it("accepts months 1..12 or none", () => {
    expect(ok(profitTrendValidator, {})).toBe(true);
    for (const m of ["1", "6", "12"]) expect(ok(profitTrendValidator, { months: m })).toBe(true);
    expect(ok(profitTrendValidator, { months: "6", branchId: UUID })).toBe(true);
  });
  it.each(["0", "13", "-1", "abc", "6.5", "007x", ""])("rejects months=%s", (m) => {
    expect(ok(profitTrendValidator, { months: m })).toBe(false);
  });
  it("rejects a bad branch", () => {
    expect(ok(profitTrendValidator, { branchId: "x" })).toBe(false);
  });
});

describe("teamActivityValidator", () => {
  it.each(["today", "week", "month"])("accepts period=%s", (period) => {
    expect(ok(teamActivityValidator, { period })).toBe(true);
    expect(ok(teamActivityValidator, { period, branchId: UUID })).toBe(true);
  });
  it("requires a known period and a valid branch", () => {
    expect(ok(teamActivityValidator, {})).toBe(false);
    expect(ok(teamActivityValidator, { period: "year" })).toBe(false);
    expect(ok(teamActivityValidator, { period: "week", branchId: "x" })).toBe(false);
  });
});
