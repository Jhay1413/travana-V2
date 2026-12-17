import { describe, expect, it } from "vitest";
import { addDays, daysBetween, formatDay, formatDayMonth, formatLongDay, formatStamp, formatStampDay, monthName } from "./dates";

describe("day helpers", () => {
  it("adds days across a month and a year end", () => {
    expect(addDays("2026-12-15", 7)).toBe("2026-12-22");
    expect(addDays("2026-12-28", 7)).toBe("2027-01-04");
    expect(addDays("2027-02-10", -14)).toBe("2027-01-27");
  });

  it("counts whole days both ways", () => {
    expect(daysBetween("2026-12-15", "2026-12-31")).toBe(16);
    expect(daysBetween("2026-12-31", "2027-02-10")).toBe(41);
    expect(daysBetween("2026-12-15", "2026-12-10")).toBe(-5);
  });

  it("formats a day, adding the year when asked for or when it isn't this year", () => {
    expect(formatDay("2026-12-17", "2026-12-15")).toBe("Thu 17 Dec");
    expect(formatDay("2026-12-17", "2026-12-15", true)).toBe("Thu 17 Dec 2026");
    expect(formatDay("2027-01-14", "2026-12-15")).toBe("Thu 14 Jan 2027");
    expect(formatLongDay("2026-12-15")).toBe("Tue 15 Dec 2026");
    expect(formatDayMonth("2026-12-04")).toBe("4 Dec");
    expect(monthName("2026-12-15")).toBe("December");
  });
});

describe("UK time stamps", () => {
  it("shows winter time as it is", () => {
    expect(formatStamp("2026-11-28T09:40:00.000Z")).toBe("28 Nov at 09:40");
    expect(formatStampDay("2026-11-28T09:40:00.000Z")).toBe("28 Nov");
  });

  it("moves to British Summer Time", () => {
    expect(formatStamp("2026-07-15T08:00:00.000Z")).toBe("15 Jul at 09:00");
    expect(formatStamp("2026-09-02T10:05:00.000Z")).toBe("2 Sep at 11:05");
  });

  it("rolls into the next London day after 23:00 UTC in summer", () => {
    expect(formatStamp("2026-07-15T23:30:00.000Z")).toBe("16 Jul at 00:30");
  });

  it("is empty for text that is not a date", () => {
    expect(formatStamp("nonsense")).toBe("");
    expect(formatStampDay("nonsense")).toBe("");
  });
});
