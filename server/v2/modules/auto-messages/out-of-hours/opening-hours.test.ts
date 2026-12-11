import { describe, expect, it } from "vitest";
import { closedPeriodStart, hasOpeningHours, isOpenAt, openIntervalOn, parseWeek, type BranchSchedule } from "./opening-hours";

const day = (d: string, open: boolean, openTime: string, closeTime: string) => ({ day: d, open, openTime, closeTime });
const WEEK = [
  day("Mon", true, "09:00", "17:30"),
  day("Tue", true, "09:00", "17:30"),
  day("Wed", true, "09:00", "17:30"),
  day("Thu", true, "09:00", "17:30"),
  day("Fri", true, "09:00", "17:30"),
  day("Sat", true, "09:00", "13:00"),
  day("Sun", false, "09:00", "17:30"),
];
const shop = (over: Partial<BranchSchedule> = {}): BranchSchedule => ({ openingHours: WEEK, bankHolidaysOpen: false, ...over });
const withDay = (name: string, o: boolean, a: string, b: string) => WEEK.map((d) => (d.day === name ? day(name, o, a, b) : d));
const z = (iso: string): Date => new Date(iso);

describe("parseWeek / hasOpeningHours", () => {
  it("accepts short and long day names", () => {
    const week = parseWeek([day("Monday", true, "09:00", "17:00"), day("sat", true, "10:00", "12:00")]);
    expect(week[0]).toEqual({ openMin: 540, closeMin: 1020 });
    expect(week[5]).toEqual({ openMin: 600, closeMin: 720 });
    expect(week[1]).toBeNull();
  });
  it("treats empty, non-array, all-closed and invalid times as no hours", () => {
    expect(hasOpeningHours([])).toBe(false);
    expect(hasOpeningHours(null)).toBe(false);
    expect(hasOpeningHours("Mon-Fri")).toBe(false);
    expect(hasOpeningHours(WEEK.map((d) => ({ ...d, open: false })))).toBe(false);
    expect(hasOpeningHours([day("Mon", true, "9am", "5pm")])).toBe(false);
    expect(hasOpeningHours([day("Mon", true, "17:00", "09:00")])).toBe(false);
    expect(hasOpeningHours([day("Mon", true, "09:00", "09:00")])).toBe(false);
  });
  it("reads a 00:00 closing time as midnight", () => {
    expect(parseWeek([day("Fri", true, "18:00", "00:00")])[4]).toEqual({ openMin: 1080, closeMin: 1440 });
  });
});

describe("isOpenAt on ordinary days (summer, UK = UTC+1)", () => {
  // Wednesday 10 June 2026
  it("opens exactly at 09:00 and closes exactly at 17:30 UK time", () => {
    expect(isOpenAt(shop(), z("2026-06-10T07:59:00Z"))).toBe(false); // 08:59 UK
    expect(isOpenAt(shop(), z("2026-06-10T08:00:00Z"))).toBe(true); // 09:00 UK
    expect(isOpenAt(shop(), z("2026-06-10T16:29:00Z"))).toBe(true); // 17:29 UK
    expect(isOpenAt(shop(), z("2026-06-10T16:30:00Z"))).toBe(false); // 17:30 UK
  });
  it("follows winter time too (UK = UTC)", () => {
    // Wednesday 11 Feb 2026
    expect(isOpenAt(shop(), z("2026-02-11T08:59:00Z"))).toBe(false);
    expect(isOpenAt(shop(), z("2026-02-11T09:00:00Z"))).toBe(true);
    expect(isOpenAt(shop(), z("2026-02-11T17:29:00Z"))).toBe(true);
    expect(isOpenAt(shop(), z("2026-02-11T17:30:00Z"))).toBe(false);
  });
  it("is closed on a closed day and just after midnight", () => {
    expect(isOpenAt(shop(), z("2026-06-14T10:00:00Z"))).toBe(false); // Sunday
    expect(isOpenAt(shop(), z("2026-06-09T23:00:00Z"))).toBe(false); // 00:00 UK Wednesday
  });
  it("uses the UK date, not the UTC date, at the day boundary", () => {
    // 23:30 UTC on Monday 8 June is 00:30 UK on Tuesday: Tuesday's hours apply (closed before 09:00).
    expect(isOpenAt(shop(), z("2026-06-08T23:30:00Z"))).toBe(false);
    // 23:00 UTC on Friday 12 June is midnight UK Saturday.
    expect(isOpenAt(shop({ openingHours: withDay("Sat", true, "00:00", "13:00") }), z("2026-06-12T23:00:00Z"))).toBe(true);
  });
  it("has no hours = never open", () => {
    expect(isOpenAt(shop({ openingHours: [] }), z("2026-06-10T10:00:00Z"))).toBe(false);
  });
});

describe("bank holidays", () => {
  const spring = "2026-05-25"; // Monday
  it("closes the whole bank holiday unless the branch opens on them", () => {
    expect(isOpenAt(shop(), z("2026-05-25T10:00:00Z"))).toBe(false);
    expect(isOpenAt(shop({ bankHolidaysOpen: true }), z("2026-05-25T10:00:00Z"))).toBe(true);
    expect(openIntervalOn(shop(), spring)).toBeNull();
  });
  it("dates the closed period from the last working day before the holiday", () => {
    // Saturday 23 May 13:00 UK (BST) = 12:00Z
    expect(closedPeriodStart(shop(), z("2026-05-25T10:00:00Z"))?.toISOString()).toBe("2026-05-23T12:00:00.000Z");
    // The day after the holiday, before opening, is the same period.
    expect(closedPeriodStart(shop(), z("2026-05-26T07:00:00Z"))?.toISOString()).toBe("2026-05-23T12:00:00.000Z");
  });
  it("Christmas run: Fri 25 Dec and the Mon 28 Dec substitute day are closed", () => {
    // Saturday 26 Dec is an ordinary Saturday (closes 13:00 GMT); the closure runs to Tuesday.
    expect(closedPeriodStart(shop(), z("2026-12-28T11:00:00Z"))?.toISOString()).toBe("2026-12-26T13:00:00.000Z");
    // Tuesday 29 Dec morning is open.
    expect(isOpenAt(shop(), z("2026-12-29T10:00:00Z"))).toBe(true);
  });
});

describe("closedPeriodStart", () => {
  it("is null while open and for a shop with no hours", () => {
    expect(closedPeriodStart(shop(), z("2026-06-10T10:00:00Z"))).toBeNull();
    expect(closedPeriodStart(shop({ openingHours: [] }), z("2026-06-10T20:00:00Z"))).toBeNull();
  });
  it("is the same instant through an evening, a night and the early morning", () => {
    const expected = "2026-06-10T16:30:00.000Z"; // Wed 17:30 UK
    expect(closedPeriodStart(shop(), z("2026-06-10T16:30:00Z"))?.toISOString()).toBe(expected);
    expect(closedPeriodStart(shop(), z("2026-06-10T22:00:00Z"))?.toISOString()).toBe(expected);
    expect(closedPeriodStart(shop(), z("2026-06-11T02:00:00Z"))?.toISOString()).toBe(expected);
    expect(closedPeriodStart(shop(), z("2026-06-11T07:59:00Z"))?.toISOString()).toBe(expected);
    expect(closedPeriodStart(shop(), z("2026-06-11T08:00:00Z"))).toBeNull();
  });
  it("starts a weekend at Saturday's close and gives Sunday and Monday-early the same start", () => {
    const expected = "2026-06-13T12:00:00.000Z"; // Sat 13:00 UK
    expect(closedPeriodStart(shop(), z("2026-06-14T12:00:00Z"))?.toISOString()).toBe(expected);
    expect(closedPeriodStart(shop(), z("2026-06-15T05:00:00Z"))?.toISOString()).toBe(expected);
  });
  it("two consecutive nights give two different periods", () => {
    const a = closedPeriodStart(shop(), z("2026-06-10T22:00:00Z"));
    const b = closedPeriodStart(shop(), z("2026-06-11T22:00:00Z"));
    expect(a?.toISOString()).not.toBe(b?.toISOString());
  });
  it("is null when the shop was not open at all in the last two weeks", () => {
    const rare = shop({ openingHours: withDay("Wed", true, "09:00", "10:00").map((d) => (d.day === "Wed" ? d : { ...d, open: false })) });
    expect(closedPeriodStart(rare, z("2026-06-10T20:00:00Z"))).not.toBeNull();
    const never = shop({ openingHours: WEEK.map((d) => ({ ...d, open: false })) });
    expect(closedPeriodStart(never, z("2026-06-10T20:00:00Z"))).toBeNull();
  });
});

describe("clock-change nights", () => {
  // Sunday opens 09:00-12:00 so the Sunday of the change is a working day.
  const sundayOpen = shop({ openingHours: withDay("Sun", true, "09:00", "12:00") });

  it("spring forward (Sunday 29 March 2026, 01:00 UTC): 09:00 BST is 08:00Z, not 09:00Z", () => {
    expect(isOpenAt(sundayOpen, z("2026-03-29T07:59:00Z"))).toBe(false); // 08:59 BST
    expect(isOpenAt(sundayOpen, z("2026-03-29T08:00:00Z"))).toBe(true); // 09:00 BST
    expect(isOpenAt(sundayOpen, z("2026-03-29T10:59:00Z"))).toBe(true); // 11:59 BST
    expect(isOpenAt(sundayOpen, z("2026-03-29T11:00:00Z"))).toBe(false); // 12:00 BST
  });
  it("spring forward: the night before still counts from Saturday's 13:00 GMT close", () => {
    expect(closedPeriodStart(sundayOpen, z("2026-03-29T00:30:00Z"))?.toISOString()).toBe("2026-03-28T13:00:00.000Z");
    expect(closedPeriodStart(sundayOpen, z("2026-03-29T07:30:00Z"))?.toISOString()).toBe("2026-03-28T13:00:00.000Z");
  });
  it("spring forward: Monday opens at 08:00Z", () => {
    expect(isOpenAt(shop(), z("2026-03-30T07:59:00Z"))).toBe(false);
    expect(isOpenAt(shop(), z("2026-03-30T08:00:00Z"))).toBe(true);
  });
  it("a late Saturday shop spanning the change closes at 23:30 GMT and stays closed through the lost hour", () => {
    const late = shop({ openingHours: withDay("Sat", true, "18:00", "23:30") });
    expect(isOpenAt(late, z("2026-03-28T23:29:00Z"))).toBe(true);
    expect(isOpenAt(late, z("2026-03-28T23:30:00Z"))).toBe(false);
    expect(closedPeriodStart(late, z("2026-03-29T01:30:00Z"))?.toISOString()).toBe("2026-03-28T23:30:00.000Z");
  });
  it("fall back (Sunday 25 October 2026, 01:00 UTC): 09:00 GMT is 09:00Z", () => {
    expect(isOpenAt(sundayOpen, z("2026-10-25T08:59:00Z"))).toBe(false);
    expect(isOpenAt(sundayOpen, z("2026-10-25T09:00:00Z"))).toBe(true);
    expect(isOpenAt(sundayOpen, z("2026-10-25T11:59:00Z"))).toBe(true);
    expect(isOpenAt(sundayOpen, z("2026-10-25T12:00:00Z"))).toBe(false);
  });
  it("fall back: the night before counts from Saturday's 13:00 BST close (12:00Z)", () => {
    expect(closedPeriodStart(sundayOpen, z("2026-10-25T00:30:00Z"))?.toISOString()).toBe("2026-10-24T12:00:00.000Z");
    expect(closedPeriodStart(sundayOpen, z("2026-10-25T08:30:00Z"))?.toISOString()).toBe("2026-10-24T12:00:00.000Z");
  });
  it("fall back: Monday opens at 09:00Z", () => {
    expect(isOpenAt(shop(), z("2026-10-26T08:59:00Z"))).toBe(false);
    expect(isOpenAt(shop(), z("2026-10-26T09:00:00Z"))).toBe(true);
  });
});
