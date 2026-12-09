import { describe, expect, it } from "vitest";
import { parseYear, viewFromPath, yearOptions } from "./routes";

describe("parseYear", () => {
  it("reads a sensible year and ignores the rest", () => {
    expect(parseYear("?year=2025", 2026)).toBe(2025);
    expect(parseYear("", 2026)).toBe(2026);
    expect(parseYear("?year=abc", 2026)).toBe(2026);
    expect(parseYear("?year=99999", 2026)).toBe(2026);
  });

  it("offers last year, this year and next", () => {
    expect(yearOptions(2026)).toEqual([2025, 2026, 2027]);
  });
});

describe("viewFromPath", () => {
  it("maps the old sub-paths to a view", () => {
    expect(viewFromPath("/agency/targets/agents")).toBe("agent");
    expect(viewFromPath("/agency/targets/shops/")).toBe("shop");
    expect(viewFromPath("/agency/targets/homeworkers")).toBe("homeworker");
  });
  it("is All for everything else", () => {
    for (const p of ["/agency/targets", "/agency/targets/allocate", "/agency/targets/business", "/agency/targets/nope"]) expect(viewFromPath(p)).toBe("all");
  });
});
