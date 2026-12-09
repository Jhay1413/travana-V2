import { describe, expect, it } from "vitest";
import { addDaysIso, dateWithTime, formatLongDate, isoDatePart } from "./stay-dates";

describe("addDaysIso", () => {
  it("adds nights within a month", () => {
    expect(addDaysIso("2026-12-21", 1)).toBe("2026-12-22");
    expect(addDaysIso("2026-11-02", 7)).toBe("2026-11-09");
  });

  it("rolls over the month and the year", () => {
    expect(addDaysIso("2026-01-30", 3)).toBe("2026-02-02");
    expect(addDaysIso("2026-12-30", 3)).toBe("2027-01-02");
    expect(addDaysIso("2026-12-31", 1)).toBe("2027-01-01");
  });

  it("handles leap years", () => {
    expect(addDaysIso("2028-02-28", 1)).toBe("2028-02-29");
    expect(addDaysIso("2027-02-28", 1)).toBe("2027-03-01");
  });

  it("accepts a date-time and returns null for a non-date", () => {
    expect(addDaysIso("2026-12-21T15:00:00.000Z", 2)).toBe("2026-12-23");
    expect(addDaysIso("", 2)).toBeNull();
    expect(addDaysIso(null, 2)).toBeNull();
    expect(addDaysIso("soon", 2)).toBeNull();
  });
});

describe("formatLongDate", () => {
  it("writes weekday, day, month and year", () => {
    expect(formatLongDate("2026-12-21")).toBe("Mon 21 Dec 2026");
    expect(formatLongDate("2026-12-22")).toBe("Tue 22 Dec 2026");
  });

  it("can leave the year off", () => {
    expect(formatLongDate("2026-12-21", false)).toBe("Mon 21 Dec");
  });

  it("is empty for a missing or bad date", () => {
    expect(formatLongDate("")).toBe("");
    expect(formatLongDate(undefined)).toBe("");
    expect(formatLongDate("2026-13-40")).toBe("");
  });
});

describe("isoDatePart / dateWithTime", () => {
  it("keeps the date part", () => {
    expect(isoDatePart("2026-12-21T15:00:00")).toBe("2026-12-21");
    expect(isoDatePart("nope")).toBe("");
  });

  it("joins date and time, and drops the time or the whole value when missing", () => {
    expect(dateWithTime("2026-12-21", "15:00", ", from ")).toBe("Mon 21 Dec 2026, from 15:00");
    expect(dateWithTime("2026-12-21", "", ", from ")).toBe("Mon 21 Dec 2026");
    expect(dateWithTime("", "15:00", ", from ")).toBe("");
    expect(dateWithTime("2026-12-21", "15:00", ", from ", false)).toBe("Mon 21 Dec, from 15:00");
  });
});
