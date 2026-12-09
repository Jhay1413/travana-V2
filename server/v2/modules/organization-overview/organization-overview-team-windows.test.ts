import { describe, it, expect } from "vitest";
import { headlineWindows, trendMonths, trendRange, workingDaysLeftInMonth } from "./organization-overview-windows";

const iso = (r: { from: Date; to: Date }) => [r.from.toISOString(), r.to.toISOString()];

describe("headlineWindows", () => {
  it("compares the same weekday a week back, last week Monday..same weekday and the month so far (GMT)", () => {
    // Wednesday 9 Dec 2026
    const w = headlineWindows(new Date("2026-12-09T12:00:00Z"));
    expect(iso(w.today)).toEqual(["2026-12-09T00:00:00.000Z", "2026-12-10T00:00:00.000Z"]);
    expect(iso(w.todayPrev)).toEqual(["2026-12-02T00:00:00.000Z", "2026-12-03T00:00:00.000Z"]);
    expect(iso(w.week)).toEqual(["2026-12-07T00:00:00.000Z", "2026-12-10T00:00:00.000Z"]);
    expect(iso(w.weekPrev)).toEqual(["2026-11-30T00:00:00.000Z", "2026-12-03T00:00:00.000Z"]);
    expect(iso(w.month)).toEqual(["2026-12-01T00:00:00.000Z", "2027-01-01T00:00:00.000Z"]);
    expect(iso(w.monthPrev)).toEqual(["2026-11-01T00:00:00.000Z", "2026-11-10T00:00:00.000Z"]);
    expect(iso(w.prevFullMonth)).toEqual(["2026-11-01T00:00:00.000Z", "2026-12-01T00:00:00.000Z"]);
  });

  it("clamps the previous-month cut-off to its length (31 Mar vs February) and uses London midnights in BST", () => {
    const w = headlineWindows(new Date("2026-03-31T12:00:00Z"));
    expect(iso(w.monthPrev)).toEqual(["2026-02-01T00:00:00.000Z", "2026-03-01T00:00:00.000Z"]);
    expect(iso(w.today)).toEqual(["2026-03-30T23:00:00.000Z", "2026-03-31T23:00:00.000Z"]);
  });

  it("January looks back to December of the previous year", () => {
    const w = headlineWindows(new Date("2026-01-15T12:00:00Z"));
    expect(iso(w.monthPrev)).toEqual(["2025-12-01T00:00:00.000Z", "2025-12-16T00:00:00.000Z"]);
    expect(iso(w.prevFullMonth)).toEqual(["2025-12-01T00:00:00.000Z", "2026-01-01T00:00:00.000Z"]);
  });

  it("a Monday week window is a single day and the previous one is last Monday", () => {
    const w = headlineWindows(new Date("2026-12-07T09:00:00Z"));
    expect(iso(w.week)).toEqual(["2026-12-07T00:00:00.000Z", "2026-12-08T00:00:00.000Z"]);
    expect(iso(w.weekPrev)).toEqual(["2026-11-30T00:00:00.000Z", "2026-12-01T00:00:00.000Z"]);
  });
});

describe("workingDaysLeftInMonth", () => {
  it("counts Mon-Sat from today inclusive to the month end (Sundays off)", () => {
    // Tue 8 Dec .. Thu 31 Dec 2026 = 24 days, minus Sundays 13, 20, 27
    expect(workingDaysLeftInMonth(new Date("2026-12-08T10:00:00Z"))).toBe(21);
  });
  it("month ends on a Sunday", () => {
    // 31 May 2026 is a Sunday. Fri 15 May .. Sun 31 May = 17 days, minus Sundays 17, 24, 31
    expect(workingDaysLeftInMonth(new Date("2026-05-15T10:00:00Z"))).toBe(14);
  });
  it("a Saturday counts, so Sat 30 May with the month ending on Sunday leaves one", () => {
    expect(workingDaysLeftInMonth(new Date("2026-05-30T10:00:00Z"))).toBe(1);
  });
  it("today on a Sunday that is the last day of the month leaves none", () => {
    expect(workingDaysLeftInMonth(new Date("2026-05-31T10:00:00Z"))).toBe(0);
  });
  it("today on a Saturday counts it and then Monday", () => {
    // Sat 28 Nov 2026: Sat 28 and Mon 30 Nov (Sun 29 is off)
    expect(workingDaysLeftInMonth(new Date("2026-11-28T10:00:00Z"))).toBe(2);
  });
  it("the first of a month counts every day except Sundays", () => {
    // Mon 1 Jun 2026: 30 days minus Sundays 7, 14, 21, 28
    expect(workingDaysLeftInMonth(new Date("2026-06-01T10:00:00Z"))).toBe(26);
  });
  it("the last day of the month counts when it is not a Sunday", () => {
    expect(workingDaysLeftInMonth(new Date("2026-06-30T10:00:00Z"))).toBe(1);
    // Sat 31 Oct 2026
    expect(workingDaysLeftInMonth(new Date("2026-10-31T10:00:00Z"))).toBe(1);
  });
  it("uses the London date late in the evening (23:30 UTC in BST is already tomorrow)", () => {
    // 29 Jun 23:30Z = 30 Jun 00:30 BST
    expect(workingDaysLeftInMonth(new Date("2026-06-29T23:30:00Z"))).toBe(1);
  });
});

describe("trendMonths / trendRange", () => {
  it("six months ending in January span the year boundary", () => {
    expect(trendMonths(6, new Date("2026-01-10T12:00:00Z")).map((m) => m.key)).toEqual([
      "2025-08", "2025-09", "2025-10", "2025-11", "2025-12", "2026-01",
    ]);
  });
  it("six months ending in February", () => {
    expect(trendMonths(6, new Date("2026-02-10T12:00:00Z")).map((m) => m.key)).toEqual([
      "2025-09", "2025-10", "2025-11", "2025-12", "2026-01", "2026-02",
    ]);
  });
  it("twelve months in December is the calendar year, one month is the current month", () => {
    const keys = trendMonths(12, new Date("2026-12-08T12:00:00Z")).map((m) => m.key);
    expect(keys[0]).toBe("2026-01");
    expect(keys[11]).toBe("2026-12");
    expect(trendMonths(1, new Date("2026-12-08T12:00:00Z")).map((m) => m.key)).toEqual(["2026-12"]);
  });
  it("the range starts at London midnight on the 1st of the first month and ends at the month end", () => {
    const r = trendRange(6, new Date("2026-01-10T12:00:00Z"));
    expect(iso(r)).toEqual(["2025-07-31T23:00:00.000Z", "2026-02-01T00:00:00.000Z"]);
  });
});

describe("headlineWindows across UK clock changes", () => {
  it("spring forward Sunday 29 Mar 2026: the day is 23h, windows stay London-midnight aligned", () => {
    const w = headlineWindows(new Date("2026-03-29T12:00:00Z")); // 13:00 BST
    expect(iso(w.today)).toEqual(["2026-03-29T00:00:00.000Z", "2026-03-29T23:00:00.000Z"]);
    // Sunday 22 Mar (GMT)
    expect(iso(w.todayPrev)).toEqual(["2026-03-22T00:00:00.000Z", "2026-03-23T00:00:00.000Z"]);
    // Monday 23 Mar (GMT) .. end of Sunday 29 Mar (BST)
    expect(iso(w.week)).toEqual(["2026-03-23T00:00:00.000Z", "2026-03-29T23:00:00.000Z"]);
    // Monday 16 Mar .. Sunday 22 Mar inclusive
    expect(iso(w.weekPrev)).toEqual(["2026-03-16T00:00:00.000Z", "2026-03-23T00:00:00.000Z"]);
    // March in full (ends at BST midnight on 1 Apr); February clamped to its 28 days
    expect(iso(w.month)).toEqual(["2026-03-01T00:00:00.000Z", "2026-03-31T23:00:00.000Z"]);
    expect(iso(w.monthPrev)).toEqual(["2026-02-01T00:00:00.000Z", "2026-03-01T00:00:00.000Z"]);
  });

  it("the Monday after the spring change starts at 23:00Z the evening before", () => {
    const w = headlineWindows(new Date("2026-03-30T12:00:00Z"));
    expect(iso(w.today)).toEqual(["2026-03-29T23:00:00.000Z", "2026-03-30T23:00:00.000Z"]);
    expect(iso(w.week)).toEqual(["2026-03-29T23:00:00.000Z", "2026-03-30T23:00:00.000Z"]);
    // Previous Monday 23 Mar is still GMT
    expect(iso(w.todayPrev)).toEqual(["2026-03-23T00:00:00.000Z", "2026-03-24T00:00:00.000Z"]);
    expect(iso(w.weekPrev)).toEqual(["2026-03-23T00:00:00.000Z", "2026-03-24T00:00:00.000Z"]);
  });

  it("fall back Sunday 25 Oct 2026: the day is 25h, windows stay London-midnight aligned", () => {
    const w = headlineWindows(new Date("2026-10-25T12:00:00Z")); // 12:00 GMT
    expect(iso(w.today)).toEqual(["2026-10-24T23:00:00.000Z", "2026-10-26T00:00:00.000Z"]);
    // Sunday 18 Oct (BST)
    expect(iso(w.todayPrev)).toEqual(["2026-10-17T23:00:00.000Z", "2026-10-18T23:00:00.000Z"]);
    // Monday 19 Oct (BST) .. end of Sunday 25 Oct (GMT)
    expect(iso(w.week)).toEqual(["2026-10-18T23:00:00.000Z", "2026-10-26T00:00:00.000Z"]);
    // Monday 12 Oct .. Sunday 18 Oct inclusive
    expect(iso(w.weekPrev)).toEqual(["2026-10-11T23:00:00.000Z", "2026-10-18T23:00:00.000Z"]);
    // October in full (ends at GMT midnight on 1 Nov); September up to and including the 25th
    expect(iso(w.month)).toEqual(["2026-09-30T23:00:00.000Z", "2026-11-01T00:00:00.000Z"]);
    expect(iso(w.monthPrev)).toEqual(["2026-08-31T23:00:00.000Z", "2026-09-25T23:00:00.000Z"]);
    expect(iso(w.prevFullMonth)).toEqual(["2026-08-31T23:00:00.000Z", "2026-09-30T23:00:00.000Z"]);
  });

  it("the Monday after the autumn change starts at GMT midnight", () => {
    const w = headlineWindows(new Date("2026-10-26T12:00:00Z"));
    expect(iso(w.today)).toEqual(["2026-10-26T00:00:00.000Z", "2026-10-27T00:00:00.000Z"]);
    expect(iso(w.weekPrev)).toEqual(["2026-10-18T23:00:00.000Z", "2026-10-19T23:00:00.000Z"]);
  });
});

describe("workingDaysLeftInMonth on clock-change Sundays", () => {
  it("29 Mar 2026 (Sunday, not counted): Mon 30 and Tue 31 remain", () => {
    expect(workingDaysLeftInMonth(new Date("2026-03-29T12:00:00Z"))).toBe(2);
  });
  it("25 Oct 2026 (Sunday, not counted): Mon 26 to Sat 31 remain", () => {
    expect(workingDaysLeftInMonth(new Date("2026-10-25T12:00:00Z"))).toBe(6);
  });
});
