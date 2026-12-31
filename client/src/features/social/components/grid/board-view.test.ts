import { describe, expect, it } from "vitest";
import type { EnrichedQuote } from "@/features/quote/types";
import type { SocialBoardFacets } from "@shared/social/social-board.contract";
import { REGION_COLOURS } from "@/components/shared/post-board/facets";
import { allTypesGeneralCount, boardPills, boardStatusCounts, cardColours, cardFacts, cardPlace, cardPrice, knownTotal, moreLabel, pickStatus, removeBoardPill, resultHeading, statusOptions, tagModel, typeTiles } from "./board-view";
import { DEFAULT_GRID_FILTERS, hasActiveFilters, type GridFilters } from "./grid-filters";

const counts = { total: 20, not_generated: 5, draft: 4, scheduled: 8, posted: 3 };
const general = { total: 4, draft: 1, scheduled: 2, posted: 1 };
const filters = (patch: Partial<GridFilters> = {}): GridFilters => ({ ...DEFAULT_GRID_FILTERS, ...patch });
const facets: SocialBoardFacets = {
  total: 20,
  statuses: { all: 20, not_generated: 5, draft: 4, scheduled: 8, posted: 3 },
  types: [
    { key: "med", label: "Mediterranean", count: 12 },
    { key: "usa", label: "USA", count: 0 },
  ],
  dests: [],
};
const quote = (patch: Record<string, unknown>): EnrichedQuote => ({ ...patch }) as unknown as EnrichedQuote;

describe("status options", () => {
  it("lists every status with its count and marks the picked one", () => {
    const options = statusOptions("draft", { ...counts, posted: 0 });
    expect(options.map((o) => [o.option.label, o.option.count])).toEqual([
      ["All posts", 20],
      ["Scheduled", 8],
      ["Drafts", 4],
      ["Posted", 0],
      ["Not scheduled", 5],
    ]);
    expect(options.filter((o) => o.option.on).map((o) => o.testId)).toEqual(["chip-status-draft"]);
  });

  it("shows no number before the counts arrive", () => {
    expect(statusOptions("all", undefined).every((o) => o.option.count === undefined)).toBe(true);
  });

  it("goes back to all posts when the active status is pressed", () => {
    expect(pickStatus("draft", "draft")).toBe("all");
    expect(pickStatus("draft", "posted")).toBe("posted");
  });

  it("adds the general posts unless a filter leaves them out", () => {
    expect(boardStatusCounts(filters({ status: "draft" }), [], facets, general)).toEqual({ total: 24, not_generated: 5, draft: 5, scheduled: 10, posted: 4 });
    for (const narrowed of [filters({ types: ["med"] }), filters({ dests: ["Majorca"] }), filters({ tag: "featured" })]) {
      expect(boardStatusCounts(narrowed, [], facets, general)?.total).toBe(20);
    }
    expect(boardStatusCounts(filters(), ["Summer"], facets, general)?.total).toBe(20);
    expect(boardStatusCounts(filters(), [], undefined, general)).toBeUndefined();
  });
});

describe("type tiles", () => {
  it("adds the general posts to All types and fades the empty types", () => {
    const tiles = typeTiles(facets, [], 4);
    expect(tiles.map((t) => [t.testId, t.countText, t.on, t.faded])).toEqual([
      ["tile-region-all", "16 posts", true, false],
      ["tile-region-med", "12 posts", false, false],
      ["tile-region-usa", "0 posts", false, true],
    ]);
  });

  it("shows All types without a number before the facets arrive", () => {
    const tiles = typeTiles(undefined, [], 0);
    expect(tiles.map((t) => [t.key, t.countText.trim(), t.faded])).toEqual([["all", "", false]]);
  });

  it("counts general posts for All types by the picked status, type or no type", () => {
    expect(allTypesGeneralCount(filters(), [], general)).toBe(4);
    expect(allTypesGeneralCount(filters({ status: "scheduled", types: ["med"] }), [], general)).toBe(2);
    expect(allTypesGeneralCount(filters({ status: "not_generated" }), [], general)).toBe(0);
    expect(allTypesGeneralCount(filters({ dests: ["Majorca"] }), [], general)).toBe(0);
    expect(allTypesGeneralCount(filters({ tag: "portal" }), [], general)).toBe(0);
    expect(allTypesGeneralCount(filters(), ["Summer"], general)).toBe(0);
    expect(allTypesGeneralCount(filters(), [], undefined)).toBe(0);
  });
});

describe("pills", () => {
  const all = filters({ status: "draft", when: "custom", from: "2027-01-05", to: "2027-01-09", tag: "portal", q: "spain" });

  it("has one pill per active filter", () => {
    expect(boardPills(all, ["Summer"]).map((p) => p.label)).toEqual(["Drafts", "5 Jan 2027 to 9 Jan 2027", "Add to Portal", "Summer", "“spain”"]);
  });

  it("has none for a custom range that narrows nothing", () => {
    expect(boardPills(filters({ when: "custom", from: "2027-01-05" }), [])).toEqual([]);
  });

  it("has one pill per type and destination, and removes them one by one", () => {
    const picked = filters({ types: ["med", "usa"], dests: ["Majorca, Alcudia"] });
    const pills = boardPills(picked, []);
    expect(pills.map((p) => [p.key, p.value, p.label])).toEqual([
      ["types", "med", "Mediterranean"],
      ["types", "usa", "USA"],
      ["dests", "Majorca, Alcudia", "Majorca, Alcudia"],
    ]);
    expect(removeBoardPill({ filters: picked, tagNames: [] }, pills[0]).filters.types).toEqual(["usa"]);
    expect(removeBoardPill({ filters: picked, tagNames: [] }, pills[2]).filters.dests).toEqual([]);
    expect(hasActiveFilters(filters({ types: ["med"] }), [])).toBe(true);
    expect(hasActiveFilters(filters({ dests: ["x"] }), [])).toBe(true);
  });

  it("removes only its own filter", () => {
    let selection = { filters: all, tagNames: ["Summer", "Winter"] };
    for (const pill of boardPills(all, ["Summer"])) selection = removeBoardPill(selection, pill);
    expect(selection).toEqual({ filters: DEFAULT_GRID_FILTERS, tagNames: ["Winter"] });
  });

  it("counts a date choice and tags as something Clear all can clear", () => {
    expect(hasActiveFilters(filters(), [])).toBe(false);
    expect(hasActiveFilters(filters({ when: "today" }), [])).toBe(true);
    expect(hasActiveFilters(filters({ when: "custom" }), [])).toBe(true);
    expect(hasActiveFilters(filters(), ["Summer"])).toBe(true);
  });
});

describe("result count", () => {
  it("adds the matching general posts to the quote total", () => {
    expect(knownTotal(filters(), [], 20, general)).toBe(24);
    expect(knownTotal(filters({ status: "draft", q: "x" }), [], 4, general)).toBe(5);
    expect(knownTotal(filters({ when: "today" }), [], 2, general)).toBe(6);
  });

  it("leaves general posts out when a filter does", () => {
    for (const narrowed of [filters({ status: "not_generated" }), filters({ tag: "featured" }), filters({ types: ["med"] }), filters({ dests: ["x"] })]) {
      expect(knownTotal(narrowed, [], 7, general)).toBe(7);
    }
    expect(knownTotal(filters(), ["Summer"], 7, undefined)).toBe(7);
  });

  it("is unknown while a count is loading", () => {
    expect(knownTotal(filters(), [], 20, undefined)).toBeUndefined();
    expect(knownTotal(filters(), [], undefined, general)).toBeUndefined();
  });

  it("words the heading and the button", () => {
    expect(resultHeading(1, 1)).toBe("1 post");
    expect(resultHeading(undefined, 7)).toBe("7 shown");
    expect(moreLabel({ total: 40, shown: 12, generalLeft: undefined, pageSize: 12 })).toBe("Show 12 more");
    expect(moreLabel({ total: 40, shown: 12, generalLeft: 3, pageSize: 12 })).toBe("Show 3 more");
    expect(moreLabel({ total: 13, shown: 12, generalLeft: 0, pageSize: 12 })).toBe("Show 1 more");
    expect(moreLabel({ total: 12, shown: 12, generalLeft: undefined, pageSize: 12 })).toBe("Show more");
    expect(moreLabel({ total: undefined, shown: 12, generalLeft: 3, pageSize: 12 })).toBe("Show more");
  });
});

describe("quote tags", () => {
  const names = Array.from({ length: 10 }, (_, i) => `Tag ${i + 1}`);

  it("shows eight, picked ones first, until Show all", () => {
    const model = tagModel(names, ["Tag 10"], "", false);
    expect(model.options).toHaveLength(8);
    expect(model.options[0]).toEqual({ value: "Tag 10", label: "Tag 10", on: true });
    expect(model.moreLabel).toBe("Show all 10");
    expect(tagModel(names, [], "", true).options).toHaveLength(10);
  });

  it("lists every match of a search and hides the toggle", () => {
    const model = tagModel(names, [], "tag 1", false);
    expect(model.options.map((o) => o.value)).toEqual(["Tag 1", "Tag 10"]);
    expect(model.hasMore).toBe(false);
  });
});

describe("card parts", () => {
  it("colours a card without a photo by its holiday type", () => {
    expect(cardColours(quote({ country_name: "Spain" }))).toEqual(REGION_COLOURS.med);
    expect(cardColours(quote({ country_name: "Barbados" }))).toEqual(REGION_COLOURS.car);
    expect(cardColours(quote({ country_name: "Spain", cruises: [{ ship: "Iona" }] }))).toEqual(REGION_COLOURS.cruise);
    expect(cardColours(quote({ country_name: "Spain", lodge_id: "l1" }))).toEqual(REGION_COLOURS.lodge);
    expect(cardColours(quote({}))).toEqual(REGION_COLOURS.other);
    expect(cardColours(null)).toEqual(["#64748B", "#1F2D44"]);
  });

  it("writes the fact chips and leaves empty fields out", () => {
    expect(
      cardFacts([
        { label: "Departing", value: "Luton" },
        { label: "Nights", value: "1" },
        { label: "Board", value: "—" },
        { label: "Travel date", value: "01/12/2026" },
      ]),
    ).toEqual(["From Luton", "1 night", "01/12/2026"]);
    expect(cardFacts([{ label: "Nights", value: "7" }, { label: "Ship", value: "Iona" }])).toEqual(["7 nights", "Iona"]);
  });

  it("names the place with the hotel or ship, and never repeats the title", () => {
    expect(cardPlace(quote({ destination_name: "Alcudia", accommodations: [{ accomodation_name: "Sun Hotel" }] }))).toEqual({ place: "Alcudia", hotel: "Sun Hotel" });
    expect(cardPlace(quote({ title: "Med cruise", cruises: [{ ship: "Iona" }] }))).toEqual({ place: "Iona", hotel: null });
    expect(cardPlace(quote({ title: "7 nights in Alcudia" }))).toEqual({ place: "", hotel: null });
    expect(cardPlace(quote({ park_name: "Oak Park" }))).toEqual({ place: "Oak Park", hotel: null });
  });

  it("uses the per-person price, else the total, else nothing", () => {
    expect(cardPrice(quote({ price_per_person: "1379", sales_price: "2758" }))).toEqual({ amount: "£1,379", perPerson: true });
    expect(cardPrice(quote({ price_per_person: null, sales_price: "2758" }))).toEqual({ amount: "£2,758", perPerson: false });
    expect(cardPrice(quote({ price_per_person: "0", sales_price: null }))).toBeNull();
  });
});
