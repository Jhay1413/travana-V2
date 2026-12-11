import { describe, expect, it } from "vitest";
import { EMPTY_TRIP_FILTERS, TRIP_LIMITS, type TripSavedView } from "@shared/trip-explorer/trip-explorer.contract";
import { VIEW_PRESETS, activeViewId, atViewLimit, nextViewName } from "./trip-views";
import { activeFilterCount, parsePriceInput, toggleIn, travelOptions } from "./trip-filter-options";

const saved = (id: string, name: string, filters = EMPTY_TRIP_FILTERS): TripSavedView => ({ id, name, filters, createdAt: "2026-12-01T00:00:00Z" });

describe("saved view names", () => {
  it("starts at My view 1", () => {
    expect(nextViewName([])).toBe("My view 1");
  });

  it("numbers after the existing views", () => {
    expect(nextViewName(["My view 1", "Weekend"])).toBe("My view 3");
  });

  it("skips a number already taken after a view was removed", () => {
    expect(nextViewName(["My view 2", "My view 3"])).toBe("My view 4");
    expect(nextViewName(["my view 3", "x", "y"])).toBe("My view 4");
  });

  it("never exceeds the name limit", () => {
    expect(nextViewName([]).length).toBeLessThanOrEqual(TRIP_LIMITS.savedViewNameMax);
  });
});

describe("views", () => {
  it("never offers a preset that depends on an inferred status", () => {
    const labels = VIEW_PRESETS.map((p) => p.label);
    expect(labels).toEqual(["All", "Departing in 30 days", "Created this week", "High value £5k+", "Open quotes"]);
    for (const preset of VIEW_PRESETS) {
      for (const status of preset.filters.statuses) expect(status.startsWith("quote:")).toBe(true);
    }
  });

  it("finds the preset or saved view the filters equal", () => {
    expect(activeViewId(EMPTY_TRIP_FILTERS, [])).toBe("all");
    expect(activeViewId({ ...EMPTY_TRIP_FILTERS, priceMin: 5000 }, [])).toBe("high");
    const mine = saved("v1", "Mine", { ...EMPTY_TRIP_FILTERS, guests: "5+" });
    expect(activeViewId({ ...EMPTY_TRIP_FILTERS, guests: "5+" }, [mine])).toBe("v1");
    expect(activeViewId({ ...EMPTY_TRIP_FILTERS, guests: "1-2" }, [mine])).toBeNull();
  });

  it("flags the 20 view limit", () => {
    const views = Array.from({ length: TRIP_LIMITS.savedViewsMax }, (_, i) => saved(`v${i}`, `V${i}`));
    expect(atViewLimit(views)).toBe(true);
    expect(atViewLimit(views.slice(1))).toBe(false);
  });
});

describe("filter options", () => {
  it("labels the next year option from the current year", () => {
    expect(travelOptions(2026).find((o) => o.value === "nextYear")?.label).toBe("In 2027");
  });

  it("counts chips, windows and price bounds", () => {
    expect(activeFilterCount(EMPTY_TRIP_FILTERS)).toBe(0);
    expect(
      activeFilterCount({
        ...EMPTY_TRIP_FILTERS,
        kind: "quote",
        statuses: ["quote:quoted"],
        agentIds: ["a", "b"],
        travel: "next30",
        priceMin: 100,
        priceMax: 900,
        q: "ignored by the count",
      }),
    ).toBe(1 + 2 + 1 + 2);
  });

  it("parses a price box to whole pounds", () => {
    expect(parsePriceInput("£1,500")).toBe(1500);
    expect(parsePriceInput("")).toBeNull();
    expect(parsePriceInput("abc")).toBeNull();
    expect(parsePriceInput("0")).toBe(0);
  });

  it("toggles a value in a list", () => {
    expect(toggleIn(["a"], "b")).toEqual(["a", "b"]);
    expect(toggleIn(["a", "b"], "a")).toEqual(["b"]);
  });
});
