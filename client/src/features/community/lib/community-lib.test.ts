import { describe, expect, it } from "vitest";
import { buildListQuery } from "../api/community.api";
import { addResultToast } from "./add-result";
import { adminStatusLabel, nextAdminStatus } from "./admin-status";
import { communityCardFields, communityCover, communityPriceLabel, communitySubtitle, formatTravelDate, safeDealUrl } from "./community-card";
import { hasActiveCommunityFilters, parseCommunityFilters, serialiseCommunityFilters } from "./community-filters";

describe("communityPriceLabel", () => {
  it("writes a per-person price with pp", () => {
    expect(communityPriceLabel({ price: "1299", priceBasis: "pp", currency: "GBP" })).toBe("£1,299pp");
  });
  it("writes a total price with total", () => {
    expect(communityPriceLabel({ price: "2598.5", priceBasis: "total", currency: "GBP" })).toBe("£2,598.5 total");
  });
  it("treats a missing basis as per person", () => {
    expect(communityPriceLabel({ price: "99", priceBasis: null, currency: "GBP" })).toBe("£99pp");
  });
  it("uses the euro sign and writes unknown currencies as their code", () => {
    expect(communityPriceLabel({ price: "500", priceBasis: "pp", currency: "EUR" })).toBe("€500pp");
    expect(communityPriceLabel({ price: "500", priceBasis: "pp", currency: "AED" })).toBe("AED 500pp");
  });
  it("shows a dash without a usable price", () => {
    expect(communityPriceLabel({ price: null, priceBasis: "pp", currency: "GBP" })).toBe("—");
    expect(communityPriceLabel({ price: "abc", priceBasis: "pp", currency: "GBP" })).toBe("—");
  });
});

describe("formatTravelDate", () => {
  it("reads a calendar day without shifting it", () => {
    expect(formatTravelDate("2026-03-14")).toBe("14/03/2026");
  });
  it("shows a dash for nothing or rubbish", () => {
    expect(formatTravelDate(null)).toBe("—");
    expect(formatTravelDate("soon")).toBe("—");
  });
});

describe("communityCardFields", () => {
  it("lists Departing, Nights, Board and Travel date, with dashes for gaps", () => {
    expect(communityCardFields({ departureAirport: "Manchester", nights: 7, boardBasis: null, travelDate: "2026-03-14" })).toEqual([
      { label: "Departing", value: "Manchester" },
      { label: "Nights", value: "7" },
      { label: "Board", value: "—" },
      { label: "Travel date", value: "14/03/2026" },
    ]);
  });
});

describe("communitySubtitle and communityCover", () => {
  it("prefers the subtitle, then the place, then the hotel", () => {
    expect(communitySubtitle({ subtitle: " Beach week ", country: "Spain", destination: "Majorca", hotelName: "H" })).toBe("Beach week");
    expect(communitySubtitle({ subtitle: null, country: "Spain", destination: "Majorca", hotelName: "H" })).toBe("Spain, Majorca");
    expect(communitySubtitle({ subtitle: null, country: null, destination: null, hotelName: "H" })).toBe("H");
    expect(communitySubtitle({ subtitle: null, country: null, destination: null, hotelName: null })).toBe("");
  });
  it("takes the first image with a url", () => {
    expect(communityCover({ images: [{ url: "" }, { url: "a.jpg" }, { url: "b.jpg" }] })).toBe("a.jpg");
    expect(communityCover({ images: [] })).toBeNull();
  });
});

describe("safeDealUrl", () => {
  it("allows http and https only", () => {
    expect(safeDealUrl("https://example.com/deal")).toBe("https://example.com/deal");
    expect(safeDealUrl("javascript:alert(1)")).toBeNull();
    expect(safeDealUrl("not a url")).toBeNull();
    expect(safeDealUrl(null)).toBeNull();
  });
});

describe("community filters", () => {
  it("round-trips non-default filters and drops the defaults", () => {
    const filters = { q: "spain", destination: "Majorca", added: "added" as const };
    expect(parseCommunityFilters(`?${serialiseCommunityFilters(filters)}`)).toEqual(filters);
    expect(serialiseCommunityFilters({ q: "", destination: "", added: "all" })).toBe("");
  });
  it("falls back to All for an unknown added value", () => {
    expect(parseCommunityFilters("?added=nope").added).toBe("all");
  });
  it("knows when a filter is on", () => {
    expect(hasActiveCommunityFilters({ q: "", destination: "", added: "all" })).toBe(false);
    expect(hasActiveCommunityFilters({ q: "", destination: "", added: "not_added" })).toBe(true);
  });
});

describe("buildListQuery", () => {
  it("sends only the filters that are set", () => {
    expect(buildListQuery({ page: 2, pageSize: 12, search: " ", destination: "", added: "all" })).toEqual({ page: 2, pageSize: 12 });
    expect(buildListQuery({ page: 1, pageSize: 12, search: " spain ", destination: "Majorca", added: "not_added" })).toEqual({
      page: 1,
      pageSize: 12,
      search: "spain",
      destination: "Majorca",
      added: "not_added",
    });
  });
});

describe("admin status", () => {
  it("toggles active and hidden, and leaves a withdrawn post alone", () => {
    expect(nextAdminStatus("active")).toBe("hidden");
    expect(nextAdminStatus("hidden")).toBe("active");
    expect(nextAdminStatus("withdrawn")).toBeNull();
  });
  it("labels each status", () => {
    expect(["active", "hidden", "withdrawn"].map((s) => adminStatusLabel(s as "active" | "hidden" | "withdrawn"))).toEqual(["Active", "Hidden", "Withdrawn"]);
  });
});

describe("addResultToast", () => {
  it("is silent for a new post and explains an already-added one", () => {
    expect(addResultToast({ postId: "p1", alreadyAdded: false, generationFailed: false })).toBeNull();
    expect(addResultToast({ postId: "p1", alreadyAdded: true, generationFailed: false })?.title).toBe("Already added");
  });
  it("warns when the text could not be written", () => {
    const toast = addResultToast({ postId: "p1", alreadyAdded: false, generationFailed: true });
    expect(toast?.description).toContain("please check it before scheduling");
    expect(toast?.variant).toBe("destructive");
  });
});
