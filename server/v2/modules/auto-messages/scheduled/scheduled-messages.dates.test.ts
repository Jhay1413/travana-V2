import { describe, expect, it } from "vitest";
import {
  birthdayMonthDaysFor,
  isBirthdayOn,
  isLeapYear,
  nextDays,
  quoteSentDayFor,
  returnDay,
  returnDayFor,
  sweepInstantOn,
  ukDayBounds,
} from "./scheduled-messages.dates";

describe("ukDayBounds", () => {
  it("is 24 hours on an ordinary winter day (GMT)", () => {
    const { start, end } = ukDayBounds("2026-01-15");
    expect(start.toISOString()).toBe("2026-01-15T00:00:00.000Z");
    expect(end.toISOString()).toBe("2026-01-16T00:00:00.000Z");
  });

  it("starts an hour earlier in UTC on a summer day (BST)", () => {
    const { start, end } = ukDayBounds("2026-07-10");
    expect(start.toISOString()).toBe("2026-07-09T23:00:00.000Z");
    expect(end.toISOString()).toBe("2026-07-10T23:00:00.000Z");
  });

  it("is 23 hours long on the spring clock change (29 March 2026)", () => {
    const { start, end } = ukDayBounds("2026-03-29");
    expect(start.toISOString()).toBe("2026-03-29T00:00:00.000Z");
    expect(end.toISOString()).toBe("2026-03-29T23:00:00.000Z");
    expect((end.getTime() - start.getTime()) / 3_600_000).toBe(23);
  });

  it("is 25 hours long on the autumn clock change (25 October 2026)", () => {
    const { start, end } = ukDayBounds("2026-10-25");
    expect(start.toISOString()).toBe("2026-10-24T23:00:00.000Z");
    expect(end.toISOString()).toBe("2026-10-26T00:00:00.000Z");
    expect((end.getTime() - start.getTime()) / 3_600_000).toBe(25);
  });

  it("a quote sent just after midnight BST belongs to the new UK day, not the UTC day", () => {
    // 00:30 BST on 2026-07-10 is 23:30Z on the 9th.
    const sent = new Date("2026-07-09T23:30:00Z");
    const { start, end } = ukDayBounds("2026-07-10");
    expect(sent >= start && sent < end).toBe(true);
    const prev = ukDayBounds("2026-07-09");
    expect(sent >= prev.start && sent < prev.end).toBe(false);
  });
});

describe("day arithmetic", () => {
  it("quote follow-up: sent day = today minus N, across a clock change and a month end", () => {
    expect(quoteSentDayFor("2026-03-30", 1)).toBe("2026-03-29");
    expect(quoteSentDayFor("2026-03-30", 2)).toBe("2026-03-28");
    expect(quoteSentDayFor("2026-11-01", 2)).toBe("2026-10-30");
    expect(quoteSentDayFor("2026-10-26", 1)).toBe("2026-10-25");
    expect(quoteSentDayFor("2026-03-02", 30)).toBe("2026-01-31");
  });

  it("welcome home: return day = travel date + nights; today minus N is matched against it", () => {
    expect(returnDay("2026-03-27", 7)).toBe("2026-04-03");
    expect(returnDay("2026-10-20", 7)).toBe("2026-10-27");
    expect(returnDayFor("2026-10-28", 1)).toBe("2026-10-27");
    expect(returnDayFor("2026-10-27", 0)).toBe("2026-10-27");
    // a booking leaving 24 Oct for 2 nights returns on the 26th, across the 25 October clock change
    expect(returnDay("2026-10-24", 2)).toBe("2026-10-26");
  });

  it("nextDays lists today and the following days", () => {
    expect(nextDays("2026-12-28", 4)).toEqual(["2026-12-28", "2026-12-29", "2026-12-30", "2026-12-31"]);
    expect(nextDays("2026-12-30", 3)).toEqual(["2026-12-30", "2026-12-31", "2027-01-01"]);
  });

  it("sweepInstantOn is 09:00 UK, an hour apart in UTC between winter and summer", () => {
    expect(sweepInstantOn("2026-01-15").toISOString()).toBe("2026-01-15T09:00:00.000Z");
    expect(sweepInstantOn("2026-07-10").toISOString()).toBe("2026-07-10T08:00:00.000Z");
    expect(sweepInstantOn("2026-03-29").toISOString()).toBe("2026-03-29T08:00:00.000Z");
  });
});

describe("birthdays and 29 February", () => {
  it("leap years", () => {
    expect([2024, 2026, 2028, 2100, 2000].map(isLeapYear)).toEqual([true, false, true, false, true]);
  });

  it("an ordinary day celebrates that month and day only", () => {
    expect(birthdayMonthDaysFor("2026-07-10")).toEqual(["07-10"]);
    expect(birthdayMonthDaysFor("2026-03-01")).toEqual(["03-01"]);
  });

  it("28 February in a non-leap year also celebrates 29 February births", () => {
    expect(birthdayMonthDaysFor("2026-02-28")).toEqual(["02-28", "02-29"]);
    expect(isBirthdayOn("1992-02-29", "2026-02-28")).toBe(true);
    expect(isBirthdayOn("1990-02-28", "2026-02-28")).toBe(true);
    expect(isBirthdayOn("1992-02-29", "2026-03-01")).toBe(false);
  });

  it("in a leap year 29 February births are celebrated on the 29th, not the 28th", () => {
    expect(birthdayMonthDaysFor("2028-02-28")).toEqual(["02-28"]);
    expect(isBirthdayOn("1992-02-29", "2028-02-28")).toBe(false);
    expect(isBirthdayOn("1992-02-29", "2028-02-29")).toBe(true);
  });

  it("2100 is not a leap year", () => {
    expect(birthdayMonthDaysFor("2100-02-28")).toEqual(["02-28", "02-29"]);
  });
});
