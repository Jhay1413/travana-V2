import { describe, expect, it } from "vitest";
import { inviteLine, longDate, seenLine, shortDate, shortDay } from "./team-time";

const now = new Date("2026-12-08T12:00:00Z");
const ago = (ms: number) => new Date(now.getTime() - ms).toISOString();
const MIN = 60_000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;
const see = (lastActiveAt: string | null, leaveUntil: string | null = null, paused = false) =>
  seenLine({ lastActiveAt, leaveUntil, now, paused });

describe("seenLine", () => {
  it("says Not seen yet when nothing is recorded or the value is not a date", () => {
    expect(see(null)).toBe("Not seen yet");
    expect(see("not a date")).toBe("Not seen yet");
  });

  it("is Online now under 5 minutes, including a clock slightly ahead", () => {
    expect(see(ago(0))).toBe("Online now");
    expect(see(ago(5 * MIN - 1))).toBe("Online now");
    expect(see(ago(-30_000))).toBe("Online now");
  });

  it("counts minutes from 5 up to 59", () => {
    expect(see(ago(5 * MIN))).toBe("Active 5 min ago");
    expect(see(ago(12 * MIN + 30_000))).toBe("Active 12 min ago");
    expect(see(ago(HOUR - 1))).toBe("Active 59 min ago");
  });

  it("counts hours from 1 up to 23", () => {
    expect(see(ago(HOUR))).toBe("Active 1 hr ago");
    expect(see(ago(23 * HOUR + 59 * MIN))).toBe("Active 23 hr ago");
  });

  it("counts days from 1, singular for one day", () => {
    expect(see(ago(DAY))).toBe("Active 1 day ago");
    expect(see(ago(3 * DAY + HOUR))).toBe("Active 3 days ago");
  });

  it("shows approved leave ahead of activity", () => {
    expect(see(ago(MIN), "2026-12-09")).toBe("Holiday until Wed 9 Dec");
    expect(see(null, "2026-12-09")).toBe("Holiday until Wed 9 Dec");
  });

  it("keeps the activity line for a paused person even if leave is set", () => {
    expect(see(ago(2 * HOUR), "2026-12-09", true)).toBe("Active 2 hr ago");
  });

  it("falls back to activity when the leave date is unreadable", () => {
    expect(see(ago(2 * HOUR), "nonsense")).toBe("Active 2 hr ago");
  });
});

describe("dates", () => {
  it("formats a bare day and a timestamp", () => {
    expect(shortDay("2026-12-09")).toBe("Wed 9 Dec");
    expect(shortDate("2026-12-05T10:00:00Z")).toBe("Sat 5 Dec 2026");
    expect(shortDay("")).toBe("");
    expect(shortDate(null)).toBe("");
  });

  it("writes the long date in London time", () => {
    expect(longDate(now)).toBe("Tuesday 8 December 2026");
  });

  it("builds the invite line", () => {
    expect(inviteLine("2026-12-05T10:00:00Z")).toBe("Invite sent Sat 5 Dec");
    expect(inviteLine(null)).toBe("Invite sent");
  });
});
