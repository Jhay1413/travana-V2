import { describe, expect, it } from "vitest";
import {
  ISELL_CHECK_CRON,
  ISELL_CHECK_TIMEZONE,
  addDaysYmd,
  afterBookingDue,
  afterBookingWindowEnd,
  afterBookingWindowStart,
  dispatchedToday,
  dueRequestsFor,
  isIsellCheckCronEnabled,
  londonToday,
  preBalanceDue,
} from "./isell-check.schedule";

describe("switch and clock", () => {
  it("is off unless the flag is exactly 'true'", () => {
    expect(isIsellCheckCronEnabled({})).toBe(false);
    expect(isIsellCheckCronEnabled({ ISELL_CHECK_CRON_ENABLED: "" })).toBe(false);
    expect(isIsellCheckCronEnabled({ ISELL_CHECK_CRON_ENABLED: "1" })).toBe(false);
    expect(isIsellCheckCronEnabled({ ISELL_CHECK_CRON_ENABLED: "TRUE" })).toBe(false);
    expect(isIsellCheckCronEnabled({ ISELL_CHECK_CRON_ENABLED: "true" })).toBe(true);
  });

  it("runs daily at 07:00 Europe/London", () => {
    expect(ISELL_CHECK_CRON).toBe("0 7 * * *");
    expect(ISELL_CHECK_TIMEZONE).toBe("Europe/London");
  });

  it("London today follows BST and GMT around midnight", () => {
    // 23:30 UTC on 30 June is already 1 July in London (BST); in winter the two days agree.
    expect(londonToday(new Date("2026-06-30T23:30:00Z"))).toBe("2026-07-01");
    expect(londonToday(new Date("2026-12-01T23:30:00Z"))).toBe("2026-12-01");
    // The 07:00 run is the same London day in both seasons.
    expect(londonToday(new Date("2026-07-01T06:00:00Z"))).toBe("2026-07-01");
    expect(londonToday(new Date("2026-12-18T07:00:00Z"))).toBe("2026-12-18");
  });

  it("London midnight on the clock-change days", () => {
    // 25 Oct 2026 (clocks back): 23:30 UTC on the 24th is 00:30 BST on the 25th.
    expect(londonToday(new Date("2026-10-24T23:30:00Z"))).toBe("2026-10-25");
    expect(londonToday(new Date("2026-10-25T00:30:00Z"))).toBe("2026-10-25");
    // 28 Mar 2027 (clocks forward): 00:30 UTC is 00:30 GMT; 23:30 UTC on the 27th is still the 27th.
    expect(londonToday(new Date("2027-03-27T23:30:00Z"))).toBe("2027-03-27");
    expect(londonToday(new Date("2027-03-28T23:30:00Z"))).toBe("2027-03-29");
  });
});

describe("calendar-day arithmetic", () => {
  it("is plain calendar days across the clock changes, month and year ends", () => {
    expect(addDaysYmd("2026-10-24", 2)).toBe("2026-10-26");
    expect(addDaysYmd("2027-03-27", 2)).toBe("2027-03-29");
    expect(addDaysYmd("2026-12-30", 3)).toBe("2027-01-02");
    expect(addDaysYmd("2027-03-01", -1)).toBe("2027-02-28");
    expect(addDaysYmd("2028-03-01", -1)).toBe("2028-02-29");
  });
});

describe("after booking (booking date + 2 days, 7 day catch-up)", () => {
  it("is not due the day after the booking, and is due 2 days after", () => {
    expect(afterBookingDue("2026-12-17", "2026-12-18")).toBeNull();
    expect(afterBookingDue("2026-12-16", "2026-12-18")).toEqual({ reason: "after_booking", targetDate: "2026-12-16" });
  });

  it("is still picked up for 7 days after it became due, then dropped", () => {
    expect(afterBookingDue("2026-12-09", "2026-12-18")).toEqual({ reason: "after_booking", targetDate: "2026-12-09" });
    expect(afterBookingDue("2026-12-08", "2026-12-18")).toBeNull();
  });

  it("the SQL window bounds match the rule exactly", () => {
    const today = "2026-12-18";
    expect(afterBookingWindowStart(today)).toBe("2026-12-09");
    expect(afterBookingWindowEnd(today)).toBe("2026-12-16");
    expect(afterBookingDue(afterBookingWindowStart(today), today)).not.toBeNull();
    expect(afterBookingDue(addDaysYmd(afterBookingWindowStart(today), -1), today)).toBeNull();
    expect(afterBookingDue(afterBookingWindowEnd(today), today)).not.toBeNull();
    expect(afterBookingDue(addDaysYmd(afterBookingWindowEnd(today), 1), today)).toBeNull();
  });

  it("works across the October clock change", () => {
    // Booked 24 Oct 2026 (BST), due check 26 Oct (GMT): the day count is calendar days, not 48 hours.
    expect(afterBookingDue("2026-10-24", "2026-10-25")).toBeNull();
    expect(afterBookingDue("2026-10-24", "2026-10-26")).toEqual({ reason: "after_booking", targetDate: "2026-10-24" });
  });
});

describe("pre-balance (4 weeks before the effective due date)", () => {
  it("starts exactly 28 days before, and stops on the due date", () => {
    expect(preBalanceDue("2027-01-30", "2027-01-01")).toBeNull();
    expect(preBalanceDue("2027-01-30", "2027-01-02")).toEqual({ reason: "pre_balance", targetDate: "2027-01-30" });
    expect(preBalanceDue("2027-01-30", "2027-01-29")).toEqual({ reason: "pre_balance", targetDate: "2027-01-30" });
    expect(preBalanceDue("2027-01-30", "2027-01-30")).toBeNull();
    expect(preBalanceDue("2027-01-30", "2027-02-02")).toBeNull();
  });

  it("a moved due date is a different target date (so a new request)", () => {
    const today = "2027-01-20";
    expect(preBalanceDue("2027-01-30", today)?.targetDate).toBe("2027-01-30");
    expect(preBalanceDue("2027-02-15", today)?.targetDate).toBe("2027-02-15");
    expect(preBalanceDue("2027-01-30", today)?.targetDate).not.toBe(preBalanceDue("2027-02-15", today)?.targetDate);
  });

  it("works across the March clock change", () => {
    expect(preBalanceDue("2027-04-10", "2027-03-12")).toBeNull();
    expect(preBalanceDue("2027-04-10", "2027-03-13")).not.toBeNull();
  });
});

describe("dueRequestsFor", () => {
  it("gives both when both are due, none when neither, and ignores a missing date", () => {
    expect(dueRequestsFor("2026-12-16", "2027-01-05", "2026-12-18").map((r) => r.reason)).toEqual(["after_booking", "pre_balance"]);
    expect(dueRequestsFor("2026-12-01", "2027-06-01", "2026-12-18")).toEqual([]);
    expect(dueRequestsFor(null, "2027-01-05", "2026-12-18").map((r) => r.reason)).toEqual(["pre_balance"]);
    expect(dueRequestsFor("2026-12-16", null, "2026-12-18").map((r) => r.reason)).toEqual(["after_booking"]);
  });
});

describe("dispatchedToday", () => {
  it("compares London days, not UTC", () => {
    const lastLate = new Date("2026-06-30T23:30:00Z"); // 00:30 on 1 July in London
    expect(dispatchedToday(lastLate, "2026-07-01")).toBe(true);
    expect(dispatchedToday(lastLate, "2026-06-30")).toBe(false);
    expect(dispatchedToday(null, "2026-07-01")).toBe(false);
  });
});
