import { describe, expect, it } from "vitest";
import type { TripTotals } from "@shared/trip-explorer/trip-explorer.contract";
import { barPercents, clampPage, footMargin, formatBarValue, glanceItems, pageCount, pageText, sectionSub } from "./trip-summary";

const totals: TripTotals = { count: 4, price: 10000, profit: 800, guests: 11, pricedCount: 4 };

describe("section tiles and glance strip", () => {
  it("shows budgets for enquiries and profit for the rest", () => {
    expect(sectionSub("enquiry", totals)).toBe("£10,000 in budgets");
    expect(sectionSub("quote", totals)).toBe("£10,000 · £800 profit");
    expect(sectionSub("all", undefined)).toBe("—");
  });

  it("lists the five glance figures", () => {
    expect(glanceItems(totals)).toEqual([
      { key: "results", label: "Results", value: "4" },
      { key: "price", label: "Total price", value: "£10,000" },
      { key: "profit", label: "Total profit", value: "£800" },
      { key: "average", label: "Average price", value: "£2,500" },
      { key: "guests", label: "Guests", value: "11" },
    ]);
  });

  it("dashes everything while loading and the average when empty", () => {
    expect(glanceItems(undefined).every((g) => g.value === "—")).toBe(true);
    expect(glanceItems({ count: 0, price: 0, profit: 0, guests: 0, pricedCount: 0 }).find((g) => g.key === "average")?.value).toBe("—");
  });

  it("averages over the rows that have a price, not every row", () => {
    const average = (t: TripTotals) => glanceItems(t).find((g) => g.key === "average")?.value;
    expect(average({ count: 4, price: 6000, profit: 0, guests: 8, pricedCount: 2 })).toBe("£3,000");
    expect(average({ count: 3, price: 0, profit: 0, guests: 3, pricedCount: 0 })).toBe("—");
  });
});

describe("charts", () => {
  it("scales bars against the biggest", () => {
    expect(barPercents([{ key: "a", label: "A", value: 50 }, { key: "b", label: "B", value: 100 }])).toEqual([50, 100]);
    expect(barPercents([])).toEqual([]);
    expect(barPercents([{ key: "a", label: "A", value: 0 }])).toEqual([0]);
  });

  it("formats each chart's values", () => {
    expect(formatBarValue("status", 7)).toBe("7");
    expect(formatBarValue("agent", 1234)).toBe("£1,234");
    expect(formatBarValue("month", 2600)).toBe("£2.6k");
  });
});

describe("paging", () => {
  it("describes the page", () => {
    expect(pageText(1, 15, 54)).toBe("Showing 1 to 15 of 54");
    expect(pageText(4, 15, 54)).toBe("Showing 46 to 54 of 54");
    expect(pageText(1, 15, 0)).toBe("0 results");
  });

  it("counts and clamps pages", () => {
    expect(pageCount(54, 15)).toBe(4);
    expect(pageCount(0, 15)).toBe(1);
    expect(clampPage(9, 54, 15)).toBe(4);
    expect(clampPage(0, 54, 15)).toBe(1);
  });
});

describe("footer margin", () => {
  it("is blank when enquiries are in the set (they carry no profit)", () => {
    expect(footMargin("all", totals)).toBe("");
    expect(footMargin("enquiry", totals)).toBe("");
    expect(footMargin("quote", undefined)).toBe("");
  });

  it("is profit over price for quotes and bookings", () => {
    expect(footMargin("booking", totals)).toBe("8.0%");
    expect(footMargin("booking", { ...totals, price: 0 })).toBe("");
  });
});
