import { describe, expect, it } from "vitest";
import { firstNameOf, greetingForHour, greetingText, londonHour } from "./greeting";

describe("greeting", () => {
  it("switches at 12 and 18", () => {
    expect(greetingForHour(0)).toBe("Good morning");
    expect(greetingForHour(11)).toBe("Good morning");
    expect(greetingForHour(12)).toBe("Good afternoon");
    expect(greetingForHour(17)).toBe("Good afternoon");
    expect(greetingForHour(18)).toBe("Good evening");
    expect(greetingForHour(23)).toBe("Good evening");
  });

  it("uses London time, not UTC", () => {
    // 11:30 UTC in June is 12:30 BST: afternoon.
    const summer = new Date("2026-06-10T11:30:00Z");
    expect(londonHour(summer)).toBe(12);
    expect(greetingText(summer, "James Love")).toBe("Good afternoon, James");
    // 11:30 UTC in December is 11:30 GMT: still morning.
    expect(greetingText(new Date("2026-12-10T11:30:00Z"), "James Love")).toBe("Good morning, James");
  });

  it("handles a missing name", () => {
    expect(firstNameOf("  Tina   Hay ")).toBe("Tina");
    expect(firstNameOf(null)).toBe("");
    expect(greetingText(new Date("2026-12-10T19:00:00Z"), undefined)).toBe("Good evening");
  });
});
