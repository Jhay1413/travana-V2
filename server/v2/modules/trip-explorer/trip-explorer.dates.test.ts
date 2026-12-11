import { describe, it, expect } from "vitest";
import { addDaysToIsoDate, addMonthsToMonthKey, calendarMonths, londonToday, resolveBounds } from "./trip-explorer.dates";

// 11 Dec 2026 is a winter day (GMT); 15 Jul 2026 is BST (UTC+1).
const NOW = new Date("2026-12-11T10:00:00Z");

describe("trip explorer dates", () => {
  it("today is the London day, not the UTC day", () => {
    expect(londonToday(new Date("2026-07-14T23:30:00Z"))).toBe("2026-07-15");
    expect(londonToday(new Date("2026-12-11T23:30:00Z"))).toBe("2026-12-11");
  });

  it("resolves the travel windows to inclusive London days", () => {
    const b = (travel: "any" | "next30" | "next90" | "nextYear" | "past") => resolveBounds({ travel, created: "any" }, NOW);
    expect(b("any")).toMatchObject({ travelFrom: null, travelTo: null });
    expect(b("next30")).toMatchObject({ travelFrom: "2026-12-11", travelTo: "2027-01-09" });
    expect(b("next90")).toMatchObject({ travelFrom: "2026-12-11", travelTo: "2027-03-10" });
    expect(b("nextYear")).toMatchObject({ travelFrom: "2027-01-01", travelTo: "2027-12-31" });
    expect(b("past")).toMatchObject({ travelFrom: null, travelTo: "2026-12-10" });
  });

  it("resolves the created windows", () => {
    const c = (created: "any" | "today" | "last7" | "thisMonth" | "last90") => resolveBounds({ travel: "any", created }, NOW);
    expect(c("any")).toMatchObject({ createdFrom: null, createdTo: null });
    expect(c("today")).toMatchObject({ createdFrom: "2026-12-11", createdTo: "2026-12-11" });
    expect(c("last7")).toMatchObject({ createdFrom: "2026-12-05", createdTo: "2026-12-11" });
    expect(c("thisMonth")).toMatchObject({ createdFrom: "2026-12-01", createdTo: "2026-12-11" });
    expect(c("last90")).toMatchObject({ createdFrom: "2026-09-13", createdTo: "2026-12-11" });
  });

  it("nextYear follows the London year across New Year's Eve", () => {
    const b = resolveBounds({ travel: "nextYear", created: "any" }, new Date("2026-12-31T23:30:00Z"));
    expect(b.travelFrom).toBe("2027-01-01");
    const after = resolveBounds({ travel: "nextYear", created: "any" }, new Date("2027-01-01T00:30:00Z"));
    expect(after.travelFrom).toBe("2028-01-01");
  });

  it("calendar months run 12 from the current London month, across the year end", () => {
    const months = calendarMonths(12, NOW);
    expect(months).toHaveLength(12);
    expect(months[0]).toBe("2026-12");
    expect(months[1]).toBe("2027-01");
    expect(months[11]).toBe("2027-11");
    expect(addMonthsToMonthKey("2027-11", 1)).toBe("2027-12");
    expect(addMonthsToMonthKey("2026-12", 1)).toBe("2027-01");
  });

  it("adds calendar days through month ends", () => {
    expect(addDaysToIsoDate("2026-12-31", 1)).toBe("2027-01-01");
    expect(addDaysToIsoDate("2027-03-01", -1)).toBe("2027-02-28");
  });
});
