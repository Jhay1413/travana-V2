import { describe, expect, it } from "vitest";
import { BAR_AREA_PX, buildChart, chartScale, shortMoney } from "./chart";
import { monthRow } from "./test-data";

describe("shortMoney", () => {
  it("uses pounds under a thousand and k above", () => {
    expect(shortMoney(950)).toBe("£950");
    expect(shortMoney(0)).toBe("£0");
    expect(shortMoney(999.5)).toBe("£1.0k");
    expect(shortMoney(6420)).toBe("£6.4k");
    expect(shortMoney(1950)).toBe("£2.0k");
    expect(shortMoney(12950)).toBe("£13.0k");
    expect(shortMoney(999950)).toBe("£1.0m");
    expect(shortMoney(1000000)).toBe("£1.0m");
    expect(shortMoney(2540000)).toBe("£2.5m");
    expect(shortMoney(-1500)).toBe("−£1.5k");
    expect(shortMoney(-0.2)).toBe("£0");
  });
});

describe("chart scale and bars", () => {
  const months = [
    monthRow({ month: "2027-01", commission: 5000, commissionPaid: 2500, commissionUnpaid: 2500, target: 4000, bookings: 1 }),
    monthRow({ month: "2027-02", commission: 10000, commissionPaid: 10000, commissionUnpaid: 0, target: 12500, bookings: 2 }),
    monthRow({ month: "2027-03", commission: 0, commissionPaid: 0, commissionUnpaid: 0, target: null, bookings: 0 }),
  ];
  it("scales to the biggest of commission and (when shown) target", () => {
    expect(chartScale(months, false)).toBe(10000);
    expect(chartScale(months, true)).toBe(12500);
  });
  it("sizes and splits the bars", () => {
    const off = buildChart(months, 1, false);
    expect(off.bars[1].height).toBe(BAR_AREA_PX);
    expect(off.bars[0].height).toBe(125);
    expect(off.bars[0].paidHeight).toBe(63);
    expect(off.bars[0].unpaidHeight).toBe(62);
    expect(off.bars.every((b) => b.targetLine === null)).toBe(true);
    expect(off.footnote).toBeNull();
    const on = buildChart(months, 1, true);
    expect(on.bars[1].height).toBe(200);
    expect(on.bars[1].targetLine).toBe(250);
    expect(on.bars[0].targetLine).toBe(80);
    expect(on.bars[2].targetLine).toBeNull();
  });
  it("marks below-target months and selection", () => {
    const c = buildChart(months, 1, true);
    expect(c.bars.map((b) => b.belowTarget)).toEqual([false, true, false]);
    expect(c.bars.map((b) => b.selected)).toEqual([false, true, false]);
    expect(c.anyBelow).toBe(true);
    expect(c.footnote).toBe("White line: company target. Months marked TARGET are short of target.");
  });
  it("hides every target marker when Show target is off", () => {
    const off = buildChart(months, 1, false);
    expect(off.bars.every((b) => !b.belowTarget && b.targetLine === null)).toBe(true);
    expect(off.anyBelow).toBe(false);
  });
  it("drops the second footnote sentence when nothing is short", () => {
    expect(buildChart([months[0]], 0, true).footnote).toBe("White line: company target.");
  });
  it("labels bars", () => {
    const b = buildChart(months, 1, true).bars;
    expect(b[0].aria).toBe("January 2027: £5,000 commission from 1 booking");
    expect(b[1].aria).toBe("February 2027: £10,000 commission from 2 bookings");
    expect(b[0].label).toBe("Jan");
    expect(b[1].short).toBe("£10.0k");
  });
  it("copes with no data at all", () => {
    const z = buildChart([monthRow({ commission: 0, commissionPaid: 0, commissionUnpaid: 0, target: null, bookings: 0 })], 0, true);
    expect(z.bars[0]).toMatchObject({ height: 0, paidHeight: 0, unpaidHeight: 0, targetLine: null, short: "£0" });
    expect(chartScale([], true)).toBe(0);
  });
});

describe("break-even line, pills and footnote", () => {
  const row = (month: string, commission: number, target: number | null, breakEven: number | null) =>
    monthRow({ month, commission, commissionPaid: 0, commissionUnpaid: commission, target, breakEven, bookings: 1 });

  it("scales to the largest of commission, target and break-even", () => {
    const m = [row("2027-01", 5000, 8000, 20000), row("2027-02", 6000, 9000, null)];
    expect(chartScale(m, true)).toBe(20000);
    expect(chartScale(m, false)).toBe(6000);
    expect(chartScale([row("2027-01", 5000, null, 7000)], true)).toBe(7000);
  });

  it("places the dashed line, and hides it when off or not set", () => {
    const m = [row("2027-01", 5000, 10000, 5000), row("2027-02", 5000, null, null)];
    const on = buildChart(m, 0, true).bars;
    expect(on[0].breakEvenLine).toBe(125);
    expect(on[0].targetLine).toBe(250);
    expect(on[1].breakEvenLine).toBeNull();
    expect(buildChart(m, 0, false).bars.every((b) => b.breakEvenLine === null)).toBe(true);
  });

  it("gives one pill per bar and break-even wins over target", () => {
    const m = [
      row("2027-01", 100, 500, 300), // below both
      row("2027-02", 400, 500, 300), // above break-even, below target
      row("2027-03", 600, 500, 300), // above both
      row("2027-04", 100, null, 300), // below break-even only
      row("2027-05", 100, 500, null), // below target only
    ];
    const bars = buildChart(m, 0, true).bars;
    expect(bars.map((b) => b.pill)).toEqual(["break-even", "target", null, "break-even", "target"]);
    expect(bars[0]).toMatchObject({ belowBreakEven: true, belowTarget: true });
    expect(buildChart(m, 0, false).bars.every((b) => b.pill === null && !b.belowBreakEven)).toBe(true);
  });

  it("writes all four footnote variants", () => {
    const targetOnly = [row("2027-01", 100, 500, null)];
    const breakEvenOnly = [row("2027-01", 100, null, 300)];
    const both = [row("2027-01", 100, 500, 300), row("2027-02", 400, 500, 300)];
    const bothAbove = [row("2027-01", 900, 500, 300)];
    expect(buildChart(targetOnly, 0, true).footnote).toBe("White line: company target. Months marked TARGET are short of target.");
    expect(buildChart(breakEvenOnly, 0, true).footnote).toBe("Red dashed line: break-even. Months marked BREAK-EVEN are below it.");
    expect(buildChart(both, 0, true).footnote).toBe(
      "White line: company target. Red dashed line: break-even. Months marked BREAK-EVEN are below it; TARGET are short of target.",
    );
    expect(buildChart(bothAbove, 0, true).footnote).toBe("White line: company target. Red dashed line: break-even.");
    expect(buildChart([row("2027-01", 100, null, null)], 0, true).footnote).toBeNull();
  });
});
