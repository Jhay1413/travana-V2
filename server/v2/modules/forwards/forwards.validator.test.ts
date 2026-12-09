import { describe, it, expect } from "vitest";
import { monthParamValidator, upcomingQueryValidator } from "./forwards.validator";

describe("monthParamValidator", () => {
  it.each(["2026-12", "2027-01"])("accepts %s", (m) => {
    expect(monthParamValidator.safeParse({ params: { month: m } }).success).toBe(true);
  });
  it.each(["2026-13", "2026-00", "2026-1", "26-12", "2026-12-01", "", "abc"])("rejects %s", (m) => {
    expect(monthParamValidator.safeParse({ params: { month: m } }).success).toBe(false);
  });
});

describe("upcomingQueryValidator", () => {
  const ok = (days?: unknown) => upcomingQueryValidator.safeParse({ query: days === undefined ? {} : { days } }).success;
  it("days is optional", () => expect(ok()).toBe(true));
  it.each(["1", "14", "60"])("accepts %s", (d) => expect(ok(d)).toBe(true));
  it.each(["0", "61", "-1", "1.5", "abc", ""])("rejects %s", (d) => expect(ok(d)).toBe(false));
});
