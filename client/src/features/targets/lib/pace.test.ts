import { describe, expect, it } from "vitest";
import { DEC, flat, gridRow, series } from "./grid-test-data";
import { buildPaceRows, paceBand } from "./pace";

const withRatio = (key: string, ratio: number, kind: "agent" | "homeworker" | "shop" = "agent") =>
  gridRow({ key, kind, name: key, profit: series({ target: flat(1000), actual: flat((11250 * ratio) / 12) }) });

describe("paceBand", () => {
  it("hit at 100%, amber within 10%, red beyond", () => {
    expect(paceBand(1)).toBe("hit");
    expect(paceBand(1.4)).toBe("hit");
    expect(paceBand(0.99)).toBe("near");
    expect(paceBand(0.9)).toBe("near");
    expect(paceBand(0.89)).toBe("miss");
  });
});

describe("buildPaceRows", () => {
  it("ranks agents and homeworkers by pace, best first, and leaves out shops and unset targets", () => {
    const rows = [
      withRatio("low", 0.7),
      withRatio("shop", 2, "shop"),
      withRatio("top", 1.3, "homeworker"),
      gridRow({ key: "none" }),
      withRatio("mid", 0.95),
    ];
    const out = buildPaceRows(rows, DEC);
    expect(out.map((r) => r.key)).toEqual(["top", "mid", "low"]);
    expect(out.map((r) => r.pct)).toEqual(["130%", "95%", "70%"]);
    expect(out.map((r) => r.band)).toEqual(["hit", "near", "miss"]);
  });

  it("caps the bar width at full and scales it against 120%", () => {
    const [top, , low] = buildPaceRows([withRatio("top", 1.5), withRatio("mid", 1), withRatio("low", 0.6)], DEC);
    expect(top.width).toBe(100);
    expect(low.width).toBe(50);
  });
});
