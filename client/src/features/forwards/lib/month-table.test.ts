import { describe, expect, it } from "vitest";
import { buildMonthTable } from "./month-table";
import { monthRow } from "./test-data";

describe("buildMonthTable", () => {
  it("formats a row and flags the selection", () => {
    const rows = buildMonthTable([monthRow({ commission: 6000, lastYearCommission: 5000 }), monthRow({ month: "2027-02" })], 1);
    expect(rows[0]).toMatchObject({
      full: "January 2027",
      window: "26 Feb to 28 Mar 2027",
      bookings: "10",
      sales: "£60,000",
      value: "£6,000",
      vs: "+20%",
      vsTone: "up",
      selected: false,
    });
    expect(rows[1].selected).toBe(true);
  });
  it("shows a minus for a drop and n/a without a last-year figure", () => {
    const rows = buildMonthTable([monthRow({ commission: 4000, lastYearCommission: 5000 }), monthRow({ lastYearCommission: null }), monthRow({ lastYearCommission: 0 })], 0);
    expect(rows[0]).toMatchObject({ vs: "−20%", vsTone: "down" });
    expect(rows[1]).toMatchObject({ vs: "n/a", vsTone: "na" });
    expect(rows[2]).toMatchObject({ vs: "n/a", vsTone: "na" });
  });
});
