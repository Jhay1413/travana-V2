import { describe, expect, it } from "vitest";
import {
  countText,
  dueText,
  formatDay,
  formatMonth,
  gbp,
  gbpShort,
  guestsText,
  marginPercent,
  marginText,
  nightsText,
  rowTitle,
  ukDay,
} from "./trip-format";
import { tripRow } from "./trip-test-data";

describe("money", () => {
  it("formats whole pounds with thousands separators", () => {
    expect(gbp(3960)).toBe("£3,960");
    expect(gbp(1234.6)).toBe("£1,235");
    expect(gbp(0)).toBe("£0");
  });

  it("puts the minus sign before the pound sign and dashes missing values", () => {
    expect(gbp(-120)).toBe("-£120");
    expect(gbp(null)).toBe("—");
    expect(gbp(undefined)).toBe("—");
  });

  it("shortens from a thousand up", () => {
    expect(gbpShort(2600)).toBe("£2.6k");
    expect(gbpShort(950)).toBe("£950");
  });

  it("puts the minus sign before the pound sign in the short form too", () => {
    expect(gbpShort(-1500)).toBe("-£1.5k");
    expect(gbpShort(-950)).toBe("-£950");
    expect(gbpShort(0)).toBe("£0");
  });
});

describe("dates", () => {
  it("formats a day as in the design", () => {
    expect(formatDay("2027-02-05")).toBe("5 Feb 27");
    expect(formatDay(null)).toBe("—");
    expect(formatDay("garbage")).toBe("—");
  });

  it("reads a timestamp as a UK day (late evening in summer is already tomorrow in UTC terms)", () => {
    expect(ukDay("2026-07-01T23:30:00.000Z")).toBe("2026-07-02");
    expect(ukDay("2026-12-01T23:30:00.000Z")).toBe("2026-12-01");
    expect(formatDay("2026-07-01T23:30:00.000Z")).toBe("2 Jul 26");
  });

  it("formats a month", () => {
    expect(formatMonth("2026-12")).toBe("Dec 2026");
  });

  it("says how soon a trip is, only within 60 days", () => {
    expect(dueText("2026-12-17", "2026-12-07")).toBe("in 10 days");
    expect(dueText("2026-12-08", "2026-12-07")).toBe("in 1 day");
    expect(dueText("2026-12-07", "2026-12-07")).toBe("today");
    expect(dueText("2026-12-06", "2026-12-07")).toBe("");
    expect(dueText("2027-06-01", "2026-12-07")).toBe("");
    expect(dueText(null, "2026-12-07")).toBe("");
  });
});

describe("people and margin", () => {
  it("lists who is travelling", () => {
    expect(guestsText({ adults: 1, children: 0, infants: 0 })).toBe("1 adult");
    expect(guestsText({ adults: 2, children: 2, infants: 0 })).toBe("2 adults, 2 children");
    expect(guestsText({ adults: 2, children: 1, infants: 1 })).toBe("2 adults, 1 child, 1 infant");
  });

  it("works out margin and is null-safe", () => {
    expect(marginPercent(312, 3960)).toBeCloseTo(7.88, 1);
    expect(marginText(312, 3960)).toBe("8%");
    expect(marginText(null, 3960)).toBe("—");
    expect(marginText(100, null)).toBe("—");
    expect(marginText(100, 0)).toBe("—");
  });
});

describe("small helpers", () => {
  it("shows the booking reference before the title", () => {
    expect(rowTitle(tripRow({ reference: "HAY10482" }))).toBe("HAY10482 · Lanzarote · 7 nights");
    expect(rowTitle(tripRow({ reference: null }))).toBe("Lanzarote · 7 nights");
  });

  it("shows nights or a dash and pluralises counts", () => {
    expect(nightsText(7)).toBe("7");
    expect(nightsText(null)).toBe("—");
    expect(countText(1, "item", "items")).toBe("1 item");
    expect(countText(3, "item", "items")).toBe("3 items");
  });
});
