import { describe, it, expect } from "vitest";
import { DEFAULT_ACTIVITY_FILTERS, presetRange, toActivityParams, withFilter } from "./activity-log-query";

describe("presetRange", () => {
  it("Today is the UK day of now", () => {
    expect(presetRange("today", new Date("2026-12-15T10:00:00Z"))).toEqual({ from: "2026-12-15", to: "2026-12-15" });
  });
  it("Last 7 days is today and the six days before it", () => {
    expect(presetRange("last7", new Date("2026-12-15T10:00:00Z"))).toEqual({ from: "2026-12-09", to: "2026-12-15" });
  });
  it("uses the UK day, not the UTC one (23:30 UTC in summer is already tomorrow in London)", () => {
    expect(presetRange("today", new Date("2026-07-01T23:30:00Z"))).toEqual({ from: "2026-07-02", to: "2026-07-02" });
  });
  it("crosses a month and year end", () => {
    expect(presetRange("last7", new Date("2027-01-03T12:00:00Z")).from).toBe("2026-12-28");
  });
});

describe("toActivityParams", () => {
  const now = new Date("2026-12-15T10:00:00Z");
  it("sends the dates and paging, and leaves empty filters out", () => {
    expect(toActivityParams(DEFAULT_ACTIVITY_FILTERS, now)).toEqual({ from: "2026-12-09", to: "2026-12-15", page: 1, pageSize: 25 });
  });
  it("adds the category, person, agency and trimmed search when set", () => {
    const params = toActivityParams({ preset: "today", category: "Clients", actorId: "u1", orgId: "o1", q: "  smith ", page: 3 }, now);
    expect(params).toEqual({ from: "2026-12-15", to: "2026-12-15", page: 3, pageSize: 25, category: "Clients", actorId: "u1", orgId: "o1", q: "smith" });
  });
  it("ignores a blank search", () => {
    expect(toActivityParams({ ...DEFAULT_ACTIVITY_FILTERS, q: "   " }, now)).not.toHaveProperty("q");
  });
});

describe("withFilter", () => {
  it("goes back to page 1 whenever a filter changes", () => {
    expect(withFilter({ ...DEFAULT_ACTIVITY_FILTERS, page: 4 }, { category: "Quotes" })).toMatchObject({ category: "Quotes", page: 1 });
  });
});
