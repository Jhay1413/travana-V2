import { describe, expect, it } from "vitest";
import { NO_BOOKINGS_TEXT, buildSteps, monthListText, monthsBelowBreakEven, monthsBelowTarget, targetStepState } from "./steps";
import { monthRow, overview } from "./test-data";

const months = (cells: Array<[string, number, number | null]>) => cells.map(([month, commission, target]) => monthRow({ month, commission, target }));

describe("monthListText", () => {
  it("joins names", () => {
    expect(monthListText(["April"])).toBe("April");
    expect(monthListText(["April", "June"])).toBe("April and June");
    expect(monthListText(["April", "June", "December"])).toBe("April, June and December");
    expect(monthListText(["A", "B", "C", "D"])).toBe("A, B, C and D");
  });
  it("truncates after four", () => {
    expect(monthListText(["A", "B", "C", "D", "E", "F"])).toBe("A, B, C, D and 2 more");
  });
});

describe("below target detection", () => {
  it("ignores months without a target and months on target", () => {
    const m = months([["2026-12", 100, null], ["2027-01", 100, 100], ["2027-02", 99, 100]]);
    expect(monthsBelowTarget(m).map((x) => x.month)).toEqual(["2027-02"]);
    expect(targetStepState(m)).toBe("below");
    expect(targetStepState(months([["2027-01", 100, 100]]))).toBe("none-below");
    expect(targetStepState(months([["2027-01", 100, null]]))).toBe("no-targets");
  });
});

describe("buildSteps", () => {
  const bal = overview().balances;
  const some = [monthRow()];
  it("explains outstanding balances in counts, never amounts owed", () => {
    expect(buildSteps(some, bal)[0]).toMatchObject({ title: "Outstanding balances", text: "3 bookings not marked fully paid. £1,156 of commission depends on them." });
    expect(buildSteps(some, { ...bal, bookingsUnpaid: 1 })[0].text).toBe("1 booking not marked fully paid. £1,156 of commission depends on them.");
    expect(buildSteps(some, { ...bal, bookingsUnpaid: 0, commissionUnpaid: 0 })[0].text).toBe("Every booking in the next 12 months is marked fully paid.");
  });
  it("names target months", () => {
    const m = months([["2027-04", 1, 5], ["2027-06", 1, 5], ["2027-12", 1, 5], ["2027-01", 9, 5]]);
    expect(buildSteps(m, bal)[1].text).toBe("April, June and December are below target. Highlighted in the chart below.");
    expect(buildSteps(months([["2027-04", 1, 5]]), bal)[1].text).toBe("April is below target. Highlighted in the chart below.");
  });
  it("handles the other two states", () => {
    expect(buildSteps(months([["2027-01", 9, 5]]), bal)[1]).toMatchObject({ text: "Every month with a target is on or above it." });
    const none = buildSteps(months([["2027-01", 9, null]]), bal)[1];
    expect(none.text).toBe("No company targets or break-even are set for these months.");
    expect(none.link).toEqual({ label: "Set targets", href: "/agency/targets" });
  });
  it("says there are no bookings instead of claiming everything is paid", () => {
    const empty = buildSteps([monthRow({ bookings: 0 })], { ...bal, bookingsUnpaid: 0, commissionUnpaid: 0, paidShare: 0 });
    expect(empty[0].text).toBe(NO_BOOKINGS_TEXT);
    expect(empty[2].text).toBe("No bookings in the next 12 months yet.");
  });
  it("shows the paid share", () => {
    expect(buildSteps(some, bal)[2].text).toBe("89% of the next 12 months' commission is on bookings marked fully paid.");
    expect(buildSteps(some, { ...bal, paidShare: 0 })[2].text).toContain("0%");
  });
});

describe("break-even in the target step", () => {
  const bal = overview().balances;
  const cell = (month: string, commission: number, target: number | null, breakEven: number | null) => monthRow({ month, commission, target, breakEven });
  const step = (m: ReturnType<typeof cell>[]) => buildSteps(m, bal)[1];

  it("finds the state in all four cases", () => {
    expect(targetStepState([cell("2027-03", 1, 5, 3), cell("2027-04", 4, 5, 3)])).toBe("below-break-even");
    expect(targetStepState([cell("2027-04", 4, 5, 3)])).toBe("below");
    expect(targetStepState([cell("2027-04", 9, 5, 3)])).toBe("none-below");
    expect(targetStepState([cell("2027-04", 9, null, 3)])).toBe("none-below");
    expect(targetStepState([cell("2027-04", 9, null, null)])).toBe("no-targets");
    expect(monthsBelowBreakEven([cell("2027-03", 1, 5, 3), cell("2027-04", 4, 5, null)]).map((x) => x.month)).toEqual(["2027-03"]);
  });

  it("names the break-even months and the other months short of target", () => {
    const m = [cell("2027-03", 1, 5, 3), cell("2027-04", 4, 5, 3), cell("2027-06", 4, 5, 3), cell("2027-07", 9, 5, 3)];
    expect(step(m).text).toBe("March is below break-even; April and June are below target. Highlighted in the chart below.");
  });

  it("drops the target part when no other month is short of target", () => {
    expect(step([cell("2027-03", 1, 5, 3), cell("2027-04", 9, 5, 3)]).text).toBe("March is below break-even. Highlighted in the chart below.");
    expect(step([cell("2027-03", 1, null, 3), cell("2027-04", 1, null, 3)]).text).toBe("March and April are below break-even. Highlighted in the chart below.");
  });

  it("keeps today's wording when only targets are set", () => {
    expect(step([cell("2027-04", 1, 5, null)]).text).toBe("April is below target. Highlighted in the chart below.");
    expect(step([cell("2027-04", 9, 5, null)]).text).toBe("Every month with a target is on or above it.");
  });

  it("mentions both when a target and a break-even are set and no month is below either", () => {
    expect(step([cell("2027-04", 9, 5, 3)]).text).toBe("Every month with a target is on or above it. Every month with a break-even is above it.");
  });

  it("says every break-even month is above it when only break-even is set", () => {
    expect(step([cell("2027-04", 9, null, 3)]).text).toBe("Every month with a break-even is above it.");
  });

  it("links to Set targets when neither is set", () => {
    const s = step([cell("2027-04", 9, null, null)]);
    expect(s.text).toBe("No company targets or break-even are set for these months.");
    expect(s.link).toEqual({ label: "Set targets", href: "/agency/targets" });
  });
});
