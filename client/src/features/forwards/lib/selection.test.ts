import { describe, expect, it } from "vitest";
import { resolveSelectedIndex } from "./selection";
import { monthRow } from "./test-data";

const list = (...keys: string[]) => keys.map((month) => monthRow({ month }));

describe("resolveSelectedIndex", () => {
  it("defaults to next month", () => {
    expect(resolveSelectedIndex(list("2026-12", "2027-01", "2027-02"), null)).toBe(1);
  });
  it("keeps the chosen month when the window rolls forward", () => {
    expect(resolveSelectedIndex(list("2027-01", "2027-02", "2027-03"), "2027-02")).toBe(1);
    expect(resolveSelectedIndex(list("2027-01", "2027-02", "2027-03"), "2027-03")).toBe(2);
  });
  it("falls back to next month when the key has gone, then the first", () => {
    expect(resolveSelectedIndex(list("2027-01", "2027-02"), "2026-12")).toBe(1);
    expect(resolveSelectedIndex(list("2027-01"), "2026-12")).toBe(0);
    expect(resolveSelectedIndex([], "2026-12")).toBe(0);
  });
});
