import { describe, expect, it } from "vitest";
import { splitListParam } from "@shared/community/community-list-param";
import {
  filtersFromSearchChange,
  DEFAULT_FEED_FILTERS,
  MAX_SEARCH_LENGTH,
  buildFeedQuery,
  clearFeedFilters,
  feedPills,
  parseFeedFilters,
  removePill,
  serialiseFeedFilters,
  toggleValue,
} from "./community-feed";

describe("parseFeedFilters / serialiseFeedFilters", () => {
  it("round-trips non-default filters and drops the defaults", () => {
    const filters = {
      when: "week" as const,
      regions: ["med", "car"],
      dests: ["Majorca", "Costa del Sol"],
      price: ["u300" as const, "600" as const],
      board: ["All inclusive"],
      who: ["Families"],
      from: ["Newcastle", "No flights"],
      q: "spain",
      sort: "price" as const,
      owner: "mine" as const,
    };
    expect(parseFeedFilters(`?${serialiseFeedFilters(filters)}`)).toEqual(filters);
    expect(serialiseFeedFilters(DEFAULT_FEED_FILTERS)).toBe("");
  });

  it("keeps a value with a comma or a backslash as ONE value through the URL, the pills and the API query", () => {
    const filters = { ...DEFAULT_FEED_FILTERS, dests: ["Majorca, Alcudia", "Crete", "A\\B,C"], from: ["Newcastle, UK"] };
    const parsed = parseFeedFilters(`?${serialiseFeedFilters(filters)}`);
    expect(parsed.dests).toEqual(["Majorca, Alcudia", "Crete", "A\\B,C"]);
    expect(parsed.from).toEqual(["Newcastle, UK"]);
    expect(feedPills(parsed).filter((p) => p.key === "dests").map((p) => p.label)).toEqual(["Majorca, Alcudia", "Crete", "A\\B,C"]);
    const query = buildFeedQuery(filters, 1, 24);
    expect(query.dests).toBe("Majorca\\, Alcudia,Crete,A\\\\B\\,C");
    expect(splitListParam(String(query.dests))).toEqual(["Majorca, Alcudia", "Crete", "A\\B,C"]);
  });

  it("reads owner=mine and nothing else as mine", () => {
    expect(parseFeedFilters("?owner=mine").owner).toBe("mine");
    expect(parseFeedFilters("?owner=x").owner).toBe("all");
    expect(serialiseFeedFilters({ ...DEFAULT_FEED_FILTERS, owner: "mine" })).toBe("owner=mine");
    expect(buildFeedQuery({ ...DEFAULT_FEED_FILTERS, owner: "mine" }, 1, 24)).toEqual({ page: 1, pageSize: 24 });
  });

  it("falls back to the defaults for unknown values", () => {
    const parsed = parseFeedFilters("?when=nope&sort=nope&price=u300,zzz&regions=,,med,med");
    expect(parsed.when).toBe("all");
    expect(parsed.sort).toBe("new");
    expect(parsed.price).toEqual(["u300"]);
    expect(parsed.regions).toEqual(["med"]);
  });

  it("caps the search text", () => {
    expect(parseFeedFilters(`?q=${"x".repeat(300)}`).q).toHaveLength(MAX_SEARCH_LENGTH);
  });
});

describe("buildFeedQuery", () => {
  it("sends only the page when nothing is set", () => {
    expect(buildFeedQuery(DEFAULT_FEED_FILTERS, 1, 24)).toEqual({ page: 1, pageSize: 24 });
  });

  it("joins lists with commas and leaves out defaults", () => {
    expect(
      buildFeedQuery({ ...DEFAULT_FEED_FILTERS, when: "today", regions: ["med", "uk"], dests: ["Crete"], q: " beach ", sort: "soon" }, 3, 24),
    ).toEqual({ page: 3, pageSize: 24, when: "today", regions: "med,uk", dests: "Crete", q: "beach", sort: "soon" });
  });

  it("accepts the optional filters of a partial set", () => {
    expect(buildFeedQuery({ price: ["1000"] }, 1, 12)).toEqual({ page: 1, pageSize: 12, price: "1000" });
  });
});

describe("filtersFromSearchChange", () => {
  it("is null when the URL matches the filters (our own update echoing back, or a different order)", () => {
    const filters = { ...DEFAULT_FEED_FILTERS, when: "week" as const, regions: ["med", "car"] };
    expect(filtersFromSearchChange(`?${serialiseFeedFilters(filters)}`, filters)).toBeNull();
    expect(filtersFromSearchChange("?regions=med,car&when=week&junk=1", filters)).toBeNull();
  });
  it("returns the new filters after Back / Forward or a menu link", () => {
    const filters = { ...DEFAULT_FEED_FILTERS, when: "week" as const };
    expect(filtersFromSearchChange("?when=today&owner=mine", filters)).toEqual({ ...DEFAULT_FEED_FILTERS, when: "today", owner: "mine" });
    expect(filtersFromSearchChange("", filters)).toEqual(DEFAULT_FEED_FILTERS);
  });
});

describe("toggleValue", () => {
  it("adds, then removes", () => {
    expect(toggleValue(["a"], "b")).toEqual(["a", "b"]);
    expect(toggleValue(["a", "b"], "a")).toEqual(["b"]);
  });
});

describe("feedPills / removePill", () => {
  const filters = { ...DEFAULT_FEED_FILTERS, when: "yesterday" as const, regions: ["med"], dests: ["Crete"], price: ["300" as const], who: ["Couples"], q: "pool" };

  it("lists the date, types, places, price, board, who, from and search, in that order", () => {
    expect(feedPills(filters, { med: "Mediterranean" }).map((p) => p.label)).toEqual(["Yesterday", "Mediterranean", "Crete", "£300 to £600", "Couples", "“pool”"]);
  });

  it("has no pills for the defaults", () => {
    expect(feedPills(DEFAULT_FEED_FILTERS)).toEqual([]);
  });

  it("removes exactly the picked pill", () => {
    const pills = feedPills(filters, {});
    const byKey = (key: string) => pills.find((p) => p.key === key);
    expect(removePill(filters, byKey("when")!).when).toBe("all");
    expect(removePill(filters, byKey("regions")!).regions).toEqual([]);
    expect(removePill(filters, byKey("dests")!).dests).toEqual([]);
    expect(removePill(filters, byKey("price")!).price).toEqual([]);
    expect(removePill(filters, byKey("who")!).who).toEqual([]);
    expect(removePill(filters, byKey("q")!).q).toBe("");
    expect(removePill(filters, byKey("when")!).regions).toEqual(["med"]);
  });

  it("Clear all keeps only the sort", () => {
    expect(clearFeedFilters({ ...filters, sort: "price" })).toEqual({ ...DEFAULT_FEED_FILTERS, sort: "price" });
  });
});
