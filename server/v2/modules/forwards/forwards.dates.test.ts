import { describe, it, expect } from "vitest";
import {
  addDaysYmd, addMonths, isInRollingOrLastYear, isInRollingWindow, lastDay, lastYearMonths,
  londonToday, paymentDate, paymentMonth, rollingMonths, travelWindow,
} from "./forwards.dates";

describe("payment date", () => {
  it("is travel date minus 56 days", () => {
    expect(paymentDate("2026-12-31")).toBe("2026-11-05");
  });
  it("crosses the year boundary", () => {
    expect(paymentDate("2027-01-10")).toBe("2026-11-15");
    expect(paymentMonth("2027-02-20")).toBe("2026-12");
  });
  it("a February payment month", () => {
    expect(paymentDate("2027-04-25")).toBe("2027-02-28");
    expect(paymentDate("2028-04-25")).toBe("2028-02-29");
  });
  it("does not shift across a DST change (spring and autumn)", () => {
    expect(paymentDate("2026-04-20")).toBe("2026-02-23"); // 56 days spanning 29 Mar
    expect(paymentDate("2026-12-01")).toBe("2026-10-06"); // spanning 25 Oct
  });
});

describe("travel windows", () => {
  it("is first/last day + 56", () => {
    expect(travelWindow("2026-12")).toEqual({ travelFrom: "2027-01-26", travelTo: "2027-02-25" });
  });
  it("handles February and leap years", () => {
    expect(lastDay("2027-02")).toBe("2027-02-28");
    expect(lastDay("2028-02")).toBe("2028-02-29");
    expect(travelWindow("2027-02")).toEqual({ travelFrom: "2027-03-29", travelTo: "2027-04-25" });
  });
  it("every travel date in a window pays in that month", () => {
    const w = travelWindow("2027-03");
    expect(paymentMonth(w.travelFrom)).toBe("2027-03");
    expect(paymentMonth(w.travelTo)).toBe("2027-03");
    expect(paymentMonth(addDaysYmd(w.travelTo, 1))).toBe("2027-04");
    expect(paymentMonth(addDaysYmd(w.travelFrom, -1))).toBe("2027-02");
  });
});

describe("rolling months", () => {
  it("is 12 months starting with the current one, across a year end", () => {
    const m = rollingMonths(new Date("2026-12-08T10:00:00Z"));
    expect(m).toHaveLength(12);
    expect(m[0]).toBe("2026-12");
    expect(m[11]).toBe("2027-11");
  });
  it("London today at 23:30 UTC in summer is already tomorrow", () => {
    expect(londonToday(new Date("2026-06-30T23:30:00Z"))).toBe("2026-07-01");
    expect(rollingMonths(new Date("2026-06-30T23:30:00Z"))[0]).toBe("2026-07");
  });
  it("last year months and range checks", () => {
    const now = new Date("2026-12-08T10:00:00Z");
    expect(lastYearMonths(now)[0]).toBe("2025-12");
    expect(addMonths("2026-01", -1)).toBe("2025-12");
    expect(isInRollingWindow("2027-11", now)).toBe(true);
    expect(isInRollingWindow("2027-12", now)).toBe(false);
    expect(isInRollingWindow("2026-11", now)).toBe(false);
    expect(isInRollingOrLastYear("2026-11", now)).toBe(true);
    expect(isInRollingOrLastYear("2025-11", now)).toBe(false);
  });
});
