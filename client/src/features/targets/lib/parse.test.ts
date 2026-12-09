import { describe, expect, it } from "vitest";
import { parseBonus, parseWhole } from "./parse";

describe("parseWhole", () => {
  it("keeps digits only", () => {
    expect(parseWhole("£12,345")).toBe(12345);
    expect(parseWhole("abc")).toBe(0);
    expect(parseWhole("")).toBe(0);
    expect(parseWhole("1.5")).toBe(1);
    expect(parseWhole("£40,000.00")).toBe(40000);
    expect(parseWhole("1,250.75")).toBe(1250);
    expect(parseWhole("£40,000")).toBe(40000);
    expect(parseWhole(".5")).toBe(0);
  });
});

describe("parseBonus", () => {
  it("treats blank as not set", () => {
    expect(parseBonus("  ")).toEqual({ ok: true, value: null });
  });
  it("accepts 0 to 100 with up to two decimals", () => {
    expect(parseBonus("2")).toEqual({ ok: true, value: 2 });
    expect(parseBonus("3.5")).toEqual({ ok: true, value: 3.5 });
    expect(parseBonus("100")).toEqual({ ok: true, value: 100 });
    expect(parseBonus("0.25")).toEqual({ ok: true, value: 0.25 });
  });
  it("rejects the rest", () => {
    for (const bad of ["101", "-1", "1.234", "abc", "1,5", "1."]) expect(parseBonus(bad)).toEqual({ ok: false });
  });
});
