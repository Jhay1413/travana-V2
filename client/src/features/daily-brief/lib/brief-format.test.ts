import { describe, expect, it } from "vitest";
import {
  countTrend,
  dayProfitSub,
  groupDayLabel,
  heroTitle,
  londonClock,
  meetingProgress,
  monthName,
  paymentDueLabel,
  paymentsSub,
  profitTrend,
  scopedCountLine,
  targetPercentText,
  targetSub,
} from "./brief-format";

describe("brief-format", () => {
  it("writes the hero title for today, yesterday and a scope", () => {
    expect(heroTitle("today", "2026-12-14", null)).toBe("Monday 14 December");
    expect(heroTitle("yesterday", "2026-12-13", null)).toBe("Yesterday, Sunday 13 December");
    expect(heroTitle("today", "2026-12-14", "Hays Travel Leeds")).toBe("Monday 14 December · Hays Travel Leeds");
  });

  it("reads the clock in London time", () => {
    expect(londonClock(new Date("2026-06-10T11:30:00Z"))).toBe("12:30");
    expect(londonClock(new Date("2026-12-10T11:30:00Z"))).toBe("11:30");
  });

  it("words the profit sub-line by day", () => {
    expect(dayProfitSub("today", 0)).toBe("No bookings yet");
    expect(dayProfitSub("today", 1)).toBe("From 1 booking so far");
    expect(dayProfitSub("today", 3)).toBe("From 3 bookings so far");
    expect(dayProfitSub("yesterday", 2)).toBe("From 2 bookings");
    expect(dayProfitSub("yesterday", 0)).toBe("No bookings");
  });

  it("compares profit with the same weekday last week", () => {
    expect(profitTrend(1500, 1000, "Monday")).toEqual({ text: "▲ £500 on last Monday", tone: "good" });
    expect(profitTrend(400, 1000, "Monday")).toEqual({ text: "▼ £600 on last Monday", tone: "bad" });
    expect(profitTrend(1000, 1000, "Monday").tone).toBe("flat");
  });

  it("shows no target instead of a percentage when none is set", () => {
    const none = { target: null, percent: null, toGo: 0, perDay: null, workingDaysLeft: 10 };
    expect(targetPercentText(none)).toBe("No target set");
    expect(targetSub(none)).toBe("Set a month target on the Targets page");
    const set = { target: 20000, percent: 37.6, toGo: 12480, perDay: 1040, workingDaysLeft: 12 };
    expect(targetPercentText(set)).toBe("38%");
    expect(targetSub(set)).toBe("£12,480 to go of £20,000 · £1,040 a day");
    expect(targetSub({ ...set, toGo: 0, percent: 120 })).toBe("Target of £20,000 reached");
  });

  it("treats fewer lost deals as good", () => {
    const base = { key: "bookings" as const, value: 5, lastWeek: 3, agencyTotal: 5 };
    expect(countTrend(base, "Monday", "today")).toEqual({ text: "▲ 2 more than last Monday (so far)", tone: "good" });
    expect(countTrend({ ...base, key: "lost", value: 1, lastWeek: 3 }, "Monday", "yesterday")).toEqual({
      text: "▼ 2 fewer than last Monday",
      tone: "good",
    });
    expect(countTrend({ ...base, key: "lost", value: 4, lastWeek: 3 }, "Monday", "today")?.tone).toBe("bad");
    expect(countTrend({ ...base, lastWeek: null }, "Monday", "today")).toBeNull();
    expect(countTrend({ ...base, lastWeek: 5 }, "Monday", "today")?.tone).toBe("flat");
  });

  it("writes the scoped count line", () => {
    expect(scopedCountLine({ key: "enquiries", value: 3, lastWeek: null, agencyTotal: 11 })).toBe("3 of 11 across the agency");
  });

  it("labels payments by how late they are", () => {
    const row = { bookingId: "b", clientName: "A", title: null, haysRef: "H", agentName: null, dueDate: "2026-12-17", daysOverdue: -3 };
    expect(paymentDueLabel(row, "2026-12-14")).toBe("Due Thu 17 Dec");
    expect(paymentDueLabel({ ...row, dueDate: "2026-12-14", daysOverdue: 0 }, "2026-12-14")).toBe("Due today");
    expect(paymentDueLabel({ ...row, dueDate: "2026-12-05", daysOverdue: 9 }, "2026-12-14")).toBe("9 days overdue");
    expect(paymentDueLabel({ ...row, daysOverdue: 1 }, "2026-12-14")).toBe("1 day overdue");
    expect(paymentsSub(2, 3, "2026-12-20")).toBe("2 overdue · 3 due by Sun 20 Dec");
  });

  it("labels the day groups and the month", () => {
    expect(groupDayLabel("2026-12-14", true)).toBe("MON 14 DEC · TODAY");
    expect(groupDayLabel("2026-12-15", false)).toBe("TUE 15 DEC");
    expect(monthName("2026-12")).toBe("December");
  });

  it("counts the meeting points covered", () => {
    expect(meetingProgress([{ ticked: true }, { ticked: false }, { ticked: true }])).toBe("2 of 3 covered");
    expect(meetingProgress([])).toBe("0 of 0 covered");
  });
});
