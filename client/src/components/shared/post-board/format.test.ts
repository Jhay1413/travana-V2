import { describe, expect, it } from "vitest";
import { avatarColour, gbpWhole, initials, postedAgo, postsText, shownPercent, shownText, todayText } from "./format";

describe("post board text helpers", () => {
  const now = new Date("2026-12-16T14:00:00Z");

  it("writes today's date in London time", () => {
    expect(todayText(now)).toBe("Wed 16 Dec 2026");
  });

  it("says how long ago a post arrived", () => {
    expect(postedAgo("2026-12-16T13:59:30Z", now)).toBe("Just now");
    expect(postedAgo("2026-12-16T13:30:00Z", now)).toBe("30 minutes ago");
    expect(postedAgo("2026-12-16T11:00:00Z", now)).toBe("3h ago");
    expect(postedAgo("2026-12-15T09:30:00Z", now)).toBe("Yesterday at 09:30");
    expect(postedAgo("not a date", now)).toBe("");
  });

  it("makes initials and a stable avatar colour", () => {
    expect(initials("Tina  Hay")).toBe("TH");
    expect(avatarColour("Tina Hay")).toBe(avatarColour("Tina Hay"));
  });

  it("writes money, counts and progress", () => {
    expect(gbpWhole("1299.4")).toBe("£1,299");
    expect(gbpWhole(null)).toBe("—");
    expect(postsText(1)).toBe("1 post");
    expect(postsText(0)).toBe("0 posts");
    expect(shownText(30, 24)).toBe("Showing 24 of 24");
    expect(shownPercent(12, 48)).toBe(25);
    expect(shownPercent(0, 0)).toBe(0);
  });
});
