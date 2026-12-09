import { describe, expect, it } from "vitest";
import type { ProfitTrendRow } from "../types";
import { buildTrendModel, shortMonth, trendScaleMax } from "./trend-bars";

const r = (month: string, profit: number, target: number | null): ProfitTrendRow => ({ month, profit, bookings: 1, target });

const rows = [
  r("2026-07", 9420, 10000),
  r("2026-08", 11250, 10000),
  r("2026-09", 8730, 10000),
  r("2026-10", 10610, 10000),
  r("2026-11", 9880, 10000),
  r("2026-12", 2940, 10000),
];

describe("buildTrendModel", () => {
  it("scales to 1.2 x the largest of target and profit", () => {
    expect(trendScaleMax(rows)).toBeCloseTo(13500);
    expect(trendScaleMax([r("2026-12", 100, 5000)])).toBeCloseTo(6000);
  });

  it("colours bars and places markers", () => {
    const m = buildTrendModel(rows, "2026-12");
    expect(m.bars.map((b) => b.tone)).toEqual(["missed", "met", "missed", "met", "missed", "current"]);
    expect(m.bars[0].label).toBe("Jul");
    expect(m.bars[0].value).toBe("£9,420");
    expect(m.bars[1].widthPct).toBeCloseTo((11250 / 13500) * 100);
    expect(m.bars[0].markerPct).toBeCloseTo((10000 / 13500) * 100);
  });

  it("writes uniform-target copy with real numbers", () => {
    const m = buildTrendModel(rows, "2026-12");
    expect(m.subtitle).toBe("Green met the £10,000 target, orange missed it. December is to date.");
    expect(m.footnote).toBe("Dashed line: £10,000 target. Scale to £13,500.");
  });

  it("places each marker at its own target when targets differ", () => {
    const m = buildTrendModel([r("2026-11", 4000, 3000), r("2026-12", 1000, 6000)], "2026-12");
    expect(m.scaleMax).toBeCloseTo(7200);
    expect(m.bars[0].markerPct).toBeCloseTo((3000 / 7200) * 100);
    expect(m.bars[1].markerPct).toBeCloseTo((6000 / 7200) * 100);
    expect(m.bars[0].tone).toBe("met");
    expect(m.footnote).toBe("Dashed line: each month's own target. Scale to £7,200.");
  });

  it("has neutral bars, no markers and says so when no target is set", () => {
    const m = buildTrendModel([r("2026-11", 4000, null), r("2026-12", 1000, null)], "2026-12");
    expect(m.bars.every((b) => b.tone === "neutral" && b.markerPct === null)).toBe(true);
    expect(m.footnote).toContain("No target set");
    expect(m.subtitle).toContain("No target");
  });

  it("treats a missing target on one month as neutral with no marker", () => {
    const m = buildTrendModel([r("2026-11", 4000, null), r("2026-12", 1000, 3000)], "2026-12");
    expect(m.bars[0]).toMatchObject({ tone: "neutral", markerPct: null });
    expect(m.bars[1].tone).toBe("current");
  });

  it("never divides by zero", () => {
    expect(trendScaleMax([r("2026-12", 0, null)])).toBe(1);
    expect(buildTrendModel([r("2026-12", 0, null)], "2026-12").bars[0].widthPct).toBe(0);
  });

  it("names short months", () => {
    expect(shortMonth("2026-03")).toBe("Mar");
  });
});
