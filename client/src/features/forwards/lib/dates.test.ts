import { describe, expect, it } from "vitest";
import { dayMonth, dayMonthYear, londonLongDate, londonMonthKey, monthName, monthShort, monthYear, shortWindow, weekdayDayMonth, windowLabel } from "./dates";

describe("forwards dates", () => {
  it("names months", () => {
    expect(monthName("2027-01")).toBe("January");
    expect(monthYear("2027-01")).toBe("January 2027");
    expect(monthShort("2026-12")).toBe("Dec");
  });
  it("formats days", () => {
    expect(dayMonth("2027-02-26")).toBe("26 Feb");
    expect(dayMonthYear("2027-03-28")).toBe("28 Mar 2027");
    expect(weekdayDayMonth("2026-12-11")).toBe("Fri 11 Dec");
    expect(weekdayDayMonth("2027-02-05")).toBe("Fri 5 Feb");
  });
  it("formats windows", () => {
    expect(shortWindow("2027-02-26", "2027-03-28")).toBe("26 Feb to 28 Mar");
    expect(windowLabel("2027-02-26", "2027-03-28")).toBe("26 Feb to 28 Mar 2027");
    expect(windowLabel("2027-12-26", "2028-01-28")).toBe("26 Dec to 28 Jan 2028");
  });
  it("returns empty text for bad input", () => {
    expect(monthName("nope")).toBe("");
    expect(windowLabel("x", "y")).toBe(" to ");
  });
  it("writes the London long date, using London's day not UTC's", () => {
    expect(londonLongDate(new Date("2026-12-10T12:00:00Z"))).toBe("Thursday 10 December 2026");
    expect(londonLongDate(new Date("2026-07-01T23:30:00Z"))).toBe("Thursday 2 July 2026");
  });
});

describe("londonMonthKey", () => {
  it("uses London's month", () => {
    expect(londonMonthKey(new Date("2026-12-10T12:00:00Z"))).toBe("2026-12");
    expect(londonMonthKey(new Date("2026-06-30T23:30:00Z"))).toBe("2026-07");
  });
});
