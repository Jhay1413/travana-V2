import { describe, expect, it } from "vitest";
import { londonLongDate, londonWeekday } from "./dashboard-date";

describe("dashboard-date", () => {
  it("formats London dates", () => {
    expect(londonLongDate(new Date("2026-10-17T10:00:00Z"))).toBe("Saturday 17 October 2026");
    expect(londonWeekday(new Date("2026-10-16T12:00:00Z"))).toBe("Friday");
  });

  it("uses the London day around midnight in BST", () => {
    // 23:30 UTC on 16 Oct is 00:30 on Saturday 17 Oct in London (BST).
    expect(londonLongDate(new Date("2026-10-16T23:30:00Z"))).toBe("Saturday 17 October 2026");
    expect(londonWeekday(new Date("2026-10-16T23:30:00Z"))).toBe("Saturday");
  });
});
