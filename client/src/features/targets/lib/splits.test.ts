import { describe, expect, it } from "vitest";
import { flat, gridRow, series, zeros } from "./grid-test-data";
import { evenSplit, lastYearShape, seasonalSplit, shapedSplit, splitTotal } from "./splits";

const total = (a: number[]) => a.reduce((s, x) => s + x, 0);

describe("seasonalSplit", () => {
  it("follows the weights and always adds up", () => {
    const m = seasonalSplit(40000);
    expect(total(m)).toBe(40000);
    expect(m[0]).toBe(Math.round((40000 * 1.25) / 12));
    expect(m[6]).toBe(Math.round((40000 * 0.8) / 12));
  });

  it("puts the rounding remainder in December", () => {
    const m = seasonalSplit(1000);
    const expected = [1.25, 1.15, 1.05, 0.95, 0.9, 0.85, 0.8, 0.85, 0.95, 1.05, 1.1, 1.1].map((w) => Math.round((1000 * w) / 12));
    expect(m.slice(0, 11)).toEqual(expected.slice(0, 11));
    expect(m[11]).toBe(1000 - total(expected.slice(0, 11)));
  });

  it("splits zero into zeros", () => {
    expect(seasonalSplit(0)).toEqual(zeros());
  });
});

describe("evenSplit", () => {
  it("is equal months with the remainder in December", () => {
    expect(evenSplit(1200)).toEqual(flat(100));
    const m = evenSplit(1205);
    expect(m.slice(0, 11)).toEqual(Array(11).fill(100));
    expect(m[11]).toBe(105);
  });

  it("never leaves December negative for small totals", () => {
    const m = evenSplit(6);
    expect(Math.min(...m)).toBeGreaterThanOrEqual(0);
    expect(total(m)).toBe(6);
  });
});

describe("shapedSplit", () => {
  it("keeps the shape of the base", () => {
    const base = [...Array(11).fill(100), 200];
    const m = shapedSplit(1300, base);
    expect(m.slice(0, 11)).toEqual(Array(11).fill(100));
    expect(m[11]).toBe(200);
  });

  it("falls back to the seasonal shape when the base is empty", () => {
    expect(shapedSplit(12000, zeros())).toEqual(seasonalSplit(12000));
  });
});

describe("splitTotal", () => {
  it("uses the seasonal shape for last year when there is no base", () => {
    expect(splitTotal(500, "last", null)).toEqual(seasonalSplit(500));
  });
  it("routes each mode", () => {
    expect(splitTotal(1200, "even", null)).toEqual(flat(100));
    expect(splitTotal(1200, "seasonal", null)).toEqual(seasonalSplit(1200));
    expect(splitTotal(1200, "last", flat(5))).toEqual(flat(100));
  });
});

describe("lastYearShape fallback chain", () => {
  const actual = [10, 20, 30, 40, 50, 60, 70, 80, 90, 100, 110, 120];
  it("prefers last year's actuals", () => {
    const row = gridRow({ key: "a", profit: series({ actual, target: flat(5) }) });
    expect(lastYearShape(row, "profit")).toEqual(actual);
  });
  it("uses last year's target when the actuals are all zero", () => {
    const row = gridRow({ key: "a", profit: series({ actual: zeros(), target: flat(5) }) });
    expect(lastYearShape(row, "profit")).toEqual(flat(5));
  });
  it("is null when there is neither", () => {
    expect(lastYearShape(gridRow({ key: "a" }), "profit")).toBeNull();
    expect(lastYearShape(undefined, "profit")).toBeNull();
  });
  it("is measure specific", () => {
    const row = gridRow({ key: "a", profit: series({ actual }), bookings: series() });
    expect(lastYearShape(row, "bookings")).toBeNull();
  });
  it("ignores negative actuals", () => {
    const row = gridRow({ key: "a", profit: series({ actual: [-5, 10, ...Array(10).fill(0)] }) });
    expect(lastYearShape(row, "profit")?.[0]).toBe(0);
  });
});
