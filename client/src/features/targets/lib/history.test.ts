import { describe, expect, it } from "vitest";
import type { HistoryItem } from "../types";
import { buildHistory, historyWhat, historyWhen, londonLongDate, londonShortDate } from "./history";

const item = (over: Partial<HistoryItem> = {}): HistoryItem => ({
  id: "1",
  at: "2026-12-02T10:00:00.000Z",
  actorName: "Tina Hay",
  action: "target.set",
  entityName: "James Love",
  kind: "agent",
  metric: "profit",
  year: 2027,
  total: 40000,
  ...over,
});

describe("historyWhat", () => {
  it("reads like the design", () => {
    expect(historyWhat(item())).toBe("James Love: 2027 profit target set to £40,000");
    expect(historyWhat(item({ metric: "bookings", total: 400, entityName: "Houghton shop", kind: "shop" }))).toBe("Houghton shop: 2027 bookings target set to 400");
  });
  it("calls the business target Company", () => {
    expect(historyWhat(item({ kind: "business", entityName: null }))).toBe("Company: 2027 profit target set to £40,000");
  });
  it("degrades when details are missing", () => {
    expect(historyWhat(item({ total: null }))).toBe("James Love: targets updated");
    expect(historyWhat(item({ total: null, entityName: null, kind: null }))).toBe("Targets updated");
    expect(historyWhat(item({ entityName: null, kind: null }))).toBe("2027 profit target set to £40,000");
    expect(historyWhat(item({ metric: null, year: null }))).toBe("James Love: targets updated");
  });
});

describe("historyWhat for an undone override", () => {
  const revert = (over: Partial<HistoryItem> = {}) =>
    item({ action: "targets.homeworker.revert", kind: "homeworker", entityName: "Hazel Hw", total: null, year: 2027, ...over });
  it("reads as put back to their own figure", () => {
    expect(historyWhat(revert())).toBe("Hazel Hw: 2027 profit target put back to their own figure");
  });
  it("degrades without a name or year", () => {
    expect(historyWhat(revert({ entityName: null }))).toBe("2027 profit target put back to their own figure");
    expect(historyWhat(revert({ year: null }))).toBe("Hazel Hw: target put back to their own figure");
  });
});

describe("historyWhen", () => {
  it("is the actor and the London date", () => {
    expect(historyWhen(item())).toBe("Tina Hay · Wed 2 Dec 2026");
  });
  it("uses the London day around midnight", () => {
    expect(londonShortDate("2026-07-01T23:30:00.000Z")).toBe("Thu 2 Jul 2026");
  });
  it("drops the date when it is not valid", () => {
    expect(historyWhen(item({ at: "nope" }))).toBe("Tina Hay");
  });
  it("formats the long hero date", () => {
    expect(londonLongDate(new Date("2026-12-07T09:00:00Z"))).toBe("Monday 7 December 2026");
  });
});

describe("buildHistory", () => {
  it("keeps the order and at most six", () => {
    const items = Array.from({ length: 9 }, (_, i) => item({ id: String(i) }));
    expect(buildHistory(items).map((h) => h.id)).toEqual(["0", "1", "2", "3", "4", "5"]);
  });
});

describe("historyWhat for a shop save shared between sellers", () => {
  it("says how many people it was shared between", () => {
    expect(historyWhat(item({ kind: "shop", entityName: "Houghton", total: 12000, sharedBetween: 3 }))).toBe("Houghton: 2027 profit target set to £12,000, shared between 3 people");
    expect(historyWhat(item({ kind: "shop", entityName: "Houghton", total: 12000, sharedBetween: 1 }))).toBe("Houghton: 2027 profit target set to £12,000, shared between 1 person");
  });
  it("leaves older entries and agent saves as they were", () => {
    expect(historyWhat(item({ kind: "shop", entityName: "Houghton", total: 12000 }))).toBe("Houghton: 2027 profit target set to £12,000");
    expect(historyWhat(item({ sharedBetween: null }))).toBe("James Love: 2027 profit target set to £40,000");
  });
});

describe("historyWhat for a break-even save", () => {
  const be = (over: Partial<HistoryItem> = {}): HistoryItem => item({ action: "targets.breakeven.set", kind: "shop", entityName: "Kensington", year: 2027, total: 100000, ...over });
  it("says it was set, with the total", () => {
    expect(historyWhat(be())).toBe("Kensington: 2027 break-even set to £100,000");
  });
  it("says it was removed when the total is 0", () => {
    expect(historyWhat(be({ total: 0 }))).toBe("Kensington: 2027 break-even removed");
  });
  it("degrades without a name", () => {
    expect(historyWhat(be({ entityName: null }))).toBe("2027 break-even set to £100,000");
  });
});
