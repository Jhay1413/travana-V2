import { describe, expect, it } from "vitest";
import {
  cardFacts,
  cardTitle,
  destinationModel,
  emptyHint,
  facetOptions,
  gbpWhole,
  heroSub,
  initials,
  posterLabel,
  postedAgo,
  regionTileModels,
  shortTravelDate,
  shownPercent,
  shownText,
  showMoreLabel,
  todayText,
  whenTabModels,
} from "./community-feed-view";
import type { CommunityFacets } from "../types";

// 16 Dec 2026 11:00 London (GMT in December).
const NOW = new Date("2026-12-16T11:00:00Z");
const ago = (minutes: number): string => new Date(NOW.getTime() - minutes * 60000).toISOString();

describe("postedAgo", () => {
  it("says Just now under two minutes and counts minutes under an hour", () => {
    expect(postedAgo(ago(0), NOW)).toBe("Just now");
    expect(postedAgo(ago(1), NOW)).toBe("Just now");
    expect(postedAgo(ago(5), NOW)).toBe("5 minutes ago");
    expect(postedAgo(ago(59), NOW)).toBe("59 minutes ago");
  });
  it("counts hours earlier the same London day", () => {
    expect(postedAgo(ago(60), NOW)).toBe("1h ago");
    expect(postedAgo(ago(10 * 60 + 30), NOW)).toBe("10h ago");
  });
  it("says Yesterday at HH:MM", () => {
    expect(postedAgo("2026-12-15T09:05:00Z", NOW)).toBe("Yesterday at 09:05");
  });
  it("adds the weekday within a week, then just the date", () => {
    expect(postedAgo("2026-12-14T16:40:00Z", NOW)).toBe("Mon 14 Dec at 16:40");
    expect(postedAgo("2026-12-02T08:00:00Z", NOW)).toBe("2 Dec at 08:00");
  });
  it("uses London time in summer", () => {
    expect(postedAgo("2026-06-14T09:05:00Z", new Date("2026-06-15T12:00:00Z"))).toBe("Yesterday at 10:05");
  });
  it("is empty for rubbish", () => {
    expect(postedAgo("nope", NOW)).toBe("");
  });
});

describe("todayText", () => {
  it("writes the weekday, date and year", () => {
    expect(todayText(NOW)).toBe("Wed 16 Dec 2026");
  });
});

describe("gbpWhole / shortTravelDate", () => {
  it("rounds to whole pounds with thousands separators", () => {
    expect(gbpWhole("1299.4")).toBe("£1,299");
    expect(gbpWhole(749)).toBe("£749");
    expect(gbpWhole(null)).toBe("—");
    expect(gbpWhole("abc")).toBe("—");
  });
  it("writes a travel date without shifting the day", () => {
    expect(shortTravelDate("2027-03-05")).toBe("5 Mar 2027");
    expect(shortTravelDate(null)).toBeNull();
    expect(shortTravelDate("soon")).toBeNull();
  });
});

describe("card text", () => {
  it("puts the hook before the title", () => {
    expect(cardTitle({ hook: "Price drop", title: "7 nights in Alcudia" })).toBe("Price drop: 7 nights in Alcudia");
    expect(cardTitle({ hook: null, title: "7 nights in Alcudia" })).toBe("7 nights in Alcudia");
  });
  it("lists the facts, with No flights when there is no airport and no empty chips", () => {
    expect(cardFacts({ travelDate: "2027-03-15", nights: 7, boardBasis: "All inclusive", departureAirport: "Newcastle", whoFor: "Families" })).toEqual([
      "15 Mar 2027",
      "7 nights",
      "All inclusive",
      "From Newcastle",
      "Families",
    ]);
    expect(cardFacts({ travelDate: null, nights: 1, boardBasis: null, departureAirport: null, whoFor: null })).toEqual(["1 night", "No flights"]);
  });
  it("names the poster, else Travana deals, and writes initials", () => {
    expect(posterLabel({ posterName: " Tina Hay " })).toBe("Tina Hay");
    expect(posterLabel({ posterName: null })).toBe("Travana deals");
    expect(initials("Tina Hay")).toBe("TH");
    expect(initials("Travana deals")).toBe("TD");
  });
});

const facets: CommunityFacets = {
  when: { today: 2, yesterday: 3, week: 9, all: 40 },
  regions: [
    { key: "med", label: "Mediterranean", count: 10 },
    { key: "car", label: "Caribbean", count: 0 },
    { key: "usa", label: "USA", count: 5 },
  ],
  dests: [],
  price: [],
  board: [],
  who: [],
  from: [],
};

describe("tabs and tiles", () => {
  it("lists the four When tabs with their counts", () => {
    expect(whenTabModels(facets).map((t) => [t.key, t.label, t.count])).toEqual([
      ["today", "Today", 2],
      ["yesterday", "Yesterday", 3],
      ["week", "This week", 9],
      ["all", "All posts", 40],
    ]);
  });
  it("puts All types first, summing the types, and marks the picked ones", () => {
    const tiles = regionTileModels(facets.regions, ["usa"]);
    expect(tiles.map((t) => [t.key, t.countText, t.on])).toEqual([
      ["all", "15 posts", false],
      ["med", "10 posts", false],
      ["car", "0 posts", false],
      ["usa", "5 posts", true],
    ]);
    expect(regionTileModels(facets.regions, [])[0].on).toBe(true);
    expect(regionTileModels(undefined, [])).toHaveLength(1);
  });
  it("writes the hero line", () => {
    expect(heroSub({ all: 312, newToday: 4 })).toBe("312 holiday posts · 4 new today");
    expect(heroSub({ all: 1, newToday: 0 })).toBe("1 holiday post · 0 new today");
    expect(heroSub(undefined)).toBe("");
  });
});

describe("facetOptions", () => {
  it("keeps picked values the server no longer lists, at zero, and dims empty ones", () => {
    const options = facetOptions([{ value: "Couples", count: 3 }], ["Groups"], ["Families", "Couples"]);
    expect(options.map((o) => [o.value, o.count, o.on, o.off])).toEqual([
      ["Families", 0, false, true],
      ["Couples", 3, false, false],
      ["Groups", 0, true, false],
    ]);
  });
});

describe("destinationModel", () => {
  const dests = Array.from({ length: 12 }, (_, i) => ({ value: `Place ${String(i).padStart(2, "0")}`, count: 20 - i }));

  it("shows the top 8 and offers Show all N", () => {
    const m = destinationModel(dests, [], "", false, []);
    expect(m.options).toHaveLength(8);
    expect(m.options[0].value).toBe("Place 00");
    expect(m.hasMore).toBe(true);
    expect(m.moreLabel).toBe("Show all 12");
    expect(m.note).toBe("12 places");
  });
  it("shows everything after Show all, with Show fewer", () => {
    const m = destinationModel(dests, [], "", true, []);
    expect(m.options).toHaveLength(12);
    expect(m.moreLabel).toBe("Show fewer");
  });
  it("lists every match for a search and hides the toggle", () => {
    const m = destinationModel(dests, [], "place 1", false, []);
    expect(m.options.map((o) => o.value)).toEqual(["Place 10", "Place 11"]);
    expect(m.hasMore).toBe(false);
  });
  it("puts picked places first and names the picked types in the note", () => {
    const m = destinationModel(dests, ["Place 11"], "", false, ["Mediterranean", "USA"]);
    expect(m.options[0].value).toBe("Place 11");
    expect(m.note).toBe("In Mediterranean, USA");
  });
  it("has no toggle for 8 places or fewer", () => {
    expect(destinationModel(dests.slice(0, 8), [], "", false, []).hasMore).toBe(false);
  });
});

describe("results footer", () => {
  it("writes Showing X of Y, the bar and Show N more", () => {
    expect(shownText(24, 60)).toBe("Showing 24 of 60");
    expect(shownPercent(24, 60)).toBe(40);
    expect(showMoreLabel(24, 60)).toBe("Show 24 more");
    expect(showMoreLabel(48, 60)).toBe("Show 12 more");
    expect(shownPercent(0, 0)).toBe(0);
  });
  it("suggests a different hint with more than one filter", () => {
    expect(emptyHint(1)).toBe("Try another date or holiday type.");
    expect(emptyHint(2)).toBe("Try removing one of the filters above.");
  });
});
