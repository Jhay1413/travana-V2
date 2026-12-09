import { describe, expect, it } from "vitest";
import { buildCheckpoint } from "./checkpoint";
import { monthRow } from "./test-data";

describe("buildCheckpoint", () => {
  it("describes a month above target", () => {
    const c = buildCheckpoint(monthRow({ commission: 6000, commissionPaid: 3000, commissionUnpaid: 3000, bookings: 10, bookingsUnpaid: 4, target: 5000 }));
    expect(c.month).toBe("January 2027");
    expect(c.total).toBe("£6,000");
    expect(c.window).toBe("26 Feb to 28 Mar 2027");
    expect(c.facts.map((f) => [f.label, f.value, f.sub])).toEqual([
      ["Bookings", "10", "avg. £600 each"],
      ["Commission, balance paid", "£3,000", "50% of the month"],
      ["Commission, balance not paid", "£3,000", "4 bookings not marked paid"],
      ["Break-even for month", "Not set", null],
      ["Target for month", "£5,000", "£1,000 above target"],
    ]);
    expect(c.facts[4].tone).toBe("green");
  });
  it("describes a month below target", () => {
    const f = buildCheckpoint(monthRow({ commission: 4000, target: 5000 })).facts[4];
    expect(f).toMatchObject({ value: "£5,000", sub: "£1,000 short: target month", tone: "red" });
  });
  it("treats exactly on target as above", () => {
    expect(buildCheckpoint(monthRow({ commission: 5000, target: 5000 })).facts[4].sub).toBe("£0 above target");
  });
  it("offers Set targets when there is no target", () => {
    expect(buildCheckpoint(monthRow({ target: null })).facts[4]).toMatchObject({ value: "Not set", sub: null, setTargetsLink: true });
  });
  it("hides the average and avoids NaN with zero bookings", () => {
    const c = buildCheckpoint(monthRow({ bookings: 0, commission: 0, commissionPaid: 0, commissionUnpaid: 0, bookingsUnpaid: 0 }));
    expect(c.facts[0].sub).toBeNull();
    expect(c.facts[1].sub).toBe("0% of the month");
    expect(c.facts[2].sub).toBe("0 bookings not marked paid");
    expect(JSON.stringify(c)).not.toContain("NaN");
  });
});

describe("break-even fact", () => {
  const fact = (over: Parameters<typeof monthRow>[0]) => buildCheckpoint(monthRow(over)).facts[3];
  it("sits fourth, before the target", () => {
    expect(buildCheckpoint(monthRow()).facts.map((f) => f.key)).toEqual(["bookings", "paid", "unpaid", "breakEven", "target"]);
  });
  it("is green at or above break-even", () => {
    expect(fact({ commission: 6000, breakEven: 5000 })).toMatchObject({ label: "Break-even for month", value: "£5,000", sub: "£1,000 above break-even", tone: "green" });
    expect(fact({ commission: 5000, breakEven: 5000 }).sub).toBe("£0 above break-even");
  });
  it("is red below break-even", () => {
    expect(fact({ commission: 4000, breakEven: 5000 })).toMatchObject({ value: "£5,000", sub: "£1,000 short: below break-even", tone: "red" });
  });
  it("offers the Targets link when not set", () => {
    expect(fact({ breakEven: null })).toMatchObject({ value: "Not set", sub: null, setTargetsLink: true, tone: "muted" });
  });
});
