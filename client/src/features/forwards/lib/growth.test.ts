import { describe, expect, it } from "vitest";
import { arrowPct, growthOnLastYear, signedPct } from "./growth";

describe("growthOnLastYear", () => {
  it("is null without a usable last-year figure", () => {
    expect(growthOnLastYear(100, null)).toBeNull();
    expect(growthOnLastYear(100, 0)).toBeNull();
  });
  it("rounds and sets direction", () => {
    expect(growthOnLastYear(6420, 5300)).toEqual({ pct: 21, tone: "up" });
    expect(growthOnLastYear(4600, 5000)).toEqual({ pct: -8, tone: "down" });
    expect(growthOnLastYear(5000, 5000)).toEqual({ pct: 0, tone: "up" });
  });
  it("formats text", () => {
    expect(signedPct({ pct: 21, tone: "up" })).toBe("+21%");
    expect(signedPct({ pct: -8, tone: "down" })).toBe("−8%");
    expect(arrowPct({ pct: 21, tone: "up" })).toBe("▲ 21%");
    expect(arrowPct({ pct: -8, tone: "down" })).toBe("▼ 8%");
  });
});
