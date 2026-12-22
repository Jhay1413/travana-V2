import { describe, expect, it } from "vitest";
import {
  HOTEL_FILTER_CHIPS,
  duplicateName,
  hitPath,
  inUseMessage,
  isInUseError,
  knownInUse,
  missingDetails,
  parseTransferMinutes,
  placeUsageText,
  plural,
  sameIds,
  selectionFromHit,
  tileSub,
  tileTarget,
  typeUsageText,
  usageSentence,
} from "./travel-data";
import { hotelListQuery } from "../api/travel-data.api";

const NONE = { quotes: 0, bookings: 0, enquiries: 0 };

describe("missingDetails", () => {
  it("lists what a hotel lacks, in the design's order", () => {
    expect(missingDetails({ starRating: null, boardBasisIds: [], roomTypeIds: [] })).toEqual(["star rating", "room types", "board types"]);
    expect(missingDetails({ starRating: 4, boardBasisIds: ["b"], roomTypeIds: [] })).toEqual(["room types"]);
  });

  it("is empty for a complete hotel", () => {
    expect(missingDetails({ starRating: 3, boardBasisIds: ["b"], roomTypeIds: ["r"] })).toEqual([]);
  });
});

describe("usage text", () => {
  it("drops zero parts and joins the rest", () => {
    expect(usageSentence(NONE)).toBe("no quotes, bookings or enquiries");
    expect(usageSentence({ quotes: 1, bookings: 0, enquiries: 0 })).toBe("1 quote");
    expect(usageSentence({ quotes: 3, bookings: 1, enquiries: 2 })).toBe("3 quotes, 1 booking and 2 enquiries");
  });

  it("describes a hotel with what it is missing, and says 'your agency' for an agency viewer", () => {
    const text = placeUsageText({ level: "hotel", usage: { quotes: 2, bookings: 0, enquiries: 0 }, scope: "agency", childCount: 0, hotelCount: 1, gaps: ["star rating"] });
    expect(text).toBe("Used in 2 quotes in your agency. Missing: star rating.");
  });

  it("describes a place by what is under it", () => {
    const text = placeUsageText({ level: "destination", usage: { quotes: 5, bookings: 1, enquiries: 0 }, scope: "platform", childCount: 1, hotelCount: 12 });
    expect(text).toBe("1 resort and 12 hotels, used in 5 quotes and 1 booking.");
  });

  it("describes a type by the hotels offering it", () => {
    expect(typeUsageText(3, NONE, "platform", "board-basis")).toBe("On 3 hotels, used in no quotes, bookings or enquiries.");
    expect(typeUsageText(0, { quotes: 4, bookings: 0, enquiries: 0 }, "platform", "package-types")).toBe("Used in 4 quotes.");
  });

  it("pluralises levels", () => {
    expect(plural(1, "country")).toBe("1 country");
    expect(plural(2, "country")).toBe("2 countries");
  });
});

describe("hotel filter mapping", () => {
  it("has the five design chips, each sent to the server as its own filter value", () => {
    expect(HOTEL_FILTER_CHIPS.map((c) => c.key)).toEqual(["all", "missing", "hidden", "five", "unused"]);
    expect(HOTEL_FILTER_CHIPS.map((c) => c.label)).toEqual(["All hotels", "Missing details", "Hidden", "5 star", "Never quoted"]);
  });

  it("builds the hotels query: no filter for all, trimmed search, page size", () => {
    expect(hotelListQuery({ filter: "all", search: "  ", page: 1 })).toEqual({ page: 1, pageSize: 50 });
    expect(hotelListQuery({ filter: "missing", search: " sol ", page: 3 })).toEqual({ page: 3, pageSize: 50, filter: "missing", search: "sol" });
  });
});

describe("count tiles", () => {
  it("the hotels tile goes to the missing-details table only when something is missing", () => {
    expect(tileTarget("hotels", 4)).toEqual({ tab: "hotels", hotelFilter: "missing" });
    expect(tileTarget("hotels", 0)).toEqual({ tab: "places" });
  });

  it("type tiles jump to their tab", () => {
    expect(tileTarget("boards", 0).tab).toBe("boards");
    expect(tileTarget("rooms", 0).tab).toBe("rooms");
    expect(tileTarget("packages", 0).tab).toBe("packages");
    expect(tileTarget("resorts", 0).tab).toBe("places");
  });

  it("the sub line is amber 'missing details' on hotels, else hidden count or all showing", () => {
    expect(tileSub("hotels", 2, 7)).toEqual({ text: "7 missing details", warn: true });
    expect(tileSub("hotels", 2, 0)).toEqual({ text: "2 hidden", warn: false });
    expect(tileSub("countries", 0, 7)).toEqual({ text: "All showing", warn: false });
  });
});

describe("delete refusals", () => {
  it("recognises the 409 IN_USE error the interceptor wraps", () => {
    const err = Object.assign(new Error("in use"), { status: 409, code: "IN_USE", data: {} });
    expect(isInUseError(err)).toBe(true);
    expect(isInUseError(Object.assign(new Error("x"), { status: 500 }))).toBe(false);
    expect(isInUseError("nope")).toBe(false);
  });

  it("says what is in the way and offers to hide instead", () => {
    const msg = inUseMessage("Half board", { children: {}, usage: { quotes: 12, bookings: 0, enquiries: 0 }, hotelsTicking: 3 });
    expect(msg).toBe("Half board can’t be deleted. It has 3 hotels offering it and 12 quotes. Hide it instead so agents can’t pick it.");
    expect(inUseMessage("Spain", { children: { destinations: 2, airports: 1 }, usage: NONE })).toContain("2 destinations and 1 airport");
  });

  it("knows an item is in use from places under it or deals using it", () => {
    expect(knownInUse(0, NONE)).toBe(false);
    expect(knownInUse(2, NONE)).toBe(true);
    expect(knownInUse(0, { quotes: 0, bookings: 1, enquiries: 0 })).toBe(true);
    expect(knownInUse(0, NONE, 4)).toBe(true);
  });
});

describe("selection and search helpers", () => {
  it("a hotel hit selects every level above it", () => {
    expect(selectionFromHit({ level: "hotel", id: "h", countryId: "c", destinationId: "d", resortId: "r" })).toEqual({ country: "c", destination: "d", resort: "r", hotel: "h" });
    expect(selectionFromHit({ level: "resort", id: "r", countryId: "c", destinationId: "d", resortId: null })).toEqual({ country: "c", destination: "d", resort: "r", hotel: null });
    expect(selectionFromHit({ level: "country", id: "c", countryId: null, destinationId: null, resortId: null })).toEqual({ country: "c", destination: null, resort: null, hotel: null });
  });

  it("the hit path shows parents only", () => {
    expect(hitPath({ level: "hotel", countryName: "Spain", destinationName: "Lanzarote", resortName: "Playa Blanca" })).toBe("Spain › Lanzarote › Playa Blanca");
    expect(hitPath({ level: "country", countryName: "Spain", destinationName: null, resortName: null })).toBe("");
  });

  it("finds a duplicate sibling name ignoring case and the row being edited", () => {
    const siblings = [{ id: "1", name: "Lanzarote" }, { id: "2", name: "Tenerife" }];
    expect(duplicateName(" lanzarote ", siblings)).toBe("Lanzarote");
    expect(duplicateName("Lanzarote", siblings, "1")).toBeNull();
    expect(duplicateName("Majorca", siblings)).toBeNull();
  });

  it("compares id lists as sets", () => {
    expect(sameIds(["a", "b"], ["b", "a"])).toBe(true);
    expect(sameIds(["a"], ["a", "b"])).toBe(false);
  });

  it("parses transfer minutes: blank clears, 0 to 1440 whole numbers only", () => {
    expect(parseTransferMinutes("")).toBeNull();
    expect(parseTransferMinutes(" 25 ")).toBe(25);
    expect(parseTransferMinutes("0")).toBe(0);
    expect(parseTransferMinutes("1441")).toBeUndefined();
    expect(parseTransferMinutes("2.5")).toBeUndefined();
    expect(parseTransferMinutes("abc")).toBeUndefined();
  });
});
