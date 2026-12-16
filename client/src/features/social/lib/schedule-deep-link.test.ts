import { describe, expect, it } from "vitest";
import { parseScheduleDeepLink, scheduleDeepLink, withoutScheduleParam } from "./schedule-deep-link";

describe("scheduleDeepLink", () => {
  it("points at the Social Posts board with the post id", () => {
    expect(scheduleDeepLink("abc-123")).toBe("/social-posts?schedule=abc-123");
  });

  it("encodes characters that would break the query string", () => {
    expect(scheduleDeepLink("a b&c")).toBe("/social-posts?schedule=a%20b%26c");
  });

  it("round-trips through the parser", () => {
    const search = scheduleDeepLink("a b&c").split("?")[1];
    expect(parseScheduleDeepLink(`?${search}`)).toBe("a b&c");
  });
});

describe("withoutScheduleParam", () => {
  it("drops the parameter and keeps the rest", () => {
    expect(withoutScheduleParam("?schedule=abc")).toBe("");
    expect(withoutScheduleParam("?status=draft&schedule=abc&q=spain")).toBe("?status=draft&q=spain");
    expect(withoutScheduleParam("?status=draft")).toBe("?status=draft");
    expect(withoutScheduleParam("")).toBe("");
  });
});

describe("parseScheduleDeepLink", () => {
  it("reads the post id", () => {
    expect(parseScheduleDeepLink("?schedule=abc")).toBe("abc");
    expect(parseScheduleDeepLink("?status=draft&schedule=abc")).toBe("abc");
  });

  it("returns null when the parameter is missing or blank", () => {
    expect(parseScheduleDeepLink("")).toBeNull();
    expect(parseScheduleDeepLink("?status=draft")).toBeNull();
    expect(parseScheduleDeepLink("?schedule=")).toBeNull();
    expect(parseScheduleDeepLink("?schedule=%20%20")).toBeNull();
  });
});
