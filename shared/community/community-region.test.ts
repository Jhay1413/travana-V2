import { describe, it, expect } from "vitest";
import {
  COMMUNITY_REGION_COUNTRIES,
  COMMUNITY_REGION_KEYS,
  COMMUNITY_REGION_LABELS,
  communityRegionFor,
  communityRegionOf,
  normaliseCountryName,
} from "./community-region";

describe("normaliseCountryName", () => {
  it("lower-cases, drops accents, dots and apostrophes, and turns & and punctuation into single spaces", () => {
    expect(normaliseCountryName("  Türkiye ")).toBe("turkiye");
    expect(normaliseCountryName("U.K.")).toBe("uk");
    expect(normaliseCountryName("St. Lucia")).toBe("st lucia");
    expect(normaliseCountryName("Turks & Caicos")).toBe("turks and caicos");
    expect(normaliseCountryName("Trinidad-and-Tobago")).toBe("trinidad and tobago");
    expect(normaliseCountryName(null)).toBe("");
  });
});

describe("communityRegionFor", () => {
  it.each([
    ["Spain", "med"], ["PORTUGAL", "med"], ["Greece", "med"], ["Turkey", "med"], ["Türkiye", "med"], ["Cyprus", "med"], ["Malta", "med"],
    ["Italy", "med"], ["Croatia", "med"], ["Montenegro", "med"], ["Albania", "med"], ["France", "med"], ["Tunisia", "med"],
    ["Morocco", "med"], ["Egypt", "med"],
    ["Barbados", "car"], ["Jamaica", "car"], ["Antigua", "car"], ["Antigua and Barbuda", "car"], ["St Lucia", "car"], ["Saint Lucia", "car"],
    ["Dominican Republic", "car"], ["Mexico", "car"], ["Cuba", "car"], ["The Bahamas", "car"], ["Grenada", "car"], ["Aruba", "car"],
    ["Turks and Caicos", "car"], ["Turks & Caicos Islands", "car"], ["St Kitts", "car"], ["Saint Kitts and Nevis", "car"], ["Tobago", "car"],
    ["Trinidad and Tobago", "car"],
    ["USA", "usa"], ["United States", "usa"], ["United States of America", "usa"], ["U.S.A.", "usa"],
    ["UAE", "uae"], ["United Arab Emirates", "uae"],
    ["Balearic Islands", "med"], ["Balearics", "med"], ["Majorca", "med"], ["Mallorca", "med"], ["Menorca", "med"], ["Ibiza", "med"],
    ["Canary Islands", "med"], ["Canaries", "med"], ["Tenerife", "med"], ["Lanzarote", "med"], ["Gran Canaria", "med"],
    ["Fuerteventura", "med"], ["Madeira", "med"], ["Republic of Türkiye", "med"],
    ["Dubai", "uae"], ["Abu Dhabi", "uae"], ["Ras Al Khaimah", "uae"], ["ras al-khaimah", "uae"],
    ["United Kingdom", "uk"], ["UK", "uk"], ["England", "uk"], ["Scotland", "uk"], ["Wales", "uk"], ["Northern Ireland", "uk"], ["Great Britain", "uk"],
  ])("%s is %s", (country, region) => {
    expect(communityRegionFor(country)).toBe(region);
  });

  it("is other for an unlisted or missing country", () => {
    expect(communityRegionFor("Thailand")).toBe("other");
    expect(communityRegionFor("")).toBe("other");
    expect(communityRegionFor(null)).toBe("other");
    expect(communityRegionFor(undefined, undefined)).toBe("other");
  });

  it("lets the holiday type win over the country (cruise, hot tub, lodge)", () => {
    expect(communityRegionFor("Spain", "Cruise Package")).toBe("cruise");
    expect(communityRegionFor("United Kingdom", "Hot Tub Break")).toBe("lodge");
    expect(communityRegionFor("England", "Lodge stay")).toBe("lodge");
    expect(communityRegionFor("Spain", "Package Holiday")).toBe("med");
    expect(communityRegionFor(null, "Cruise")).toBe("cruise");
    expect(communityRegionFor("Spain", "cruise and stay")).toBe("cruise");
  });

  it("does not match a partial country name", () => {
    expect(communityRegionFor("Spanish Riviera")).toBe("other");
    expect(communityRegionFor("Mexico City")).toBe("other");
  });
});

describe("the explicit lists", () => {
  it("keep every alias in normalised form and never list a country twice", () => {
    const all = Object.values(COMMUNITY_REGION_COUNTRIES).flat();
    for (const name of all) expect(normaliseCountryName(name)).toBe(name);
    expect(new Set(all).size).toBe(all.length);
  });
  it("have a label for every region key plus other", () => {
    for (const key of [...COMMUNITY_REGION_KEYS, "other" as const]) expect(COMMUNITY_REGION_LABELS[key]).toBeTruthy();
  });
});

describe("communityRegionOf", () => {
  it("reads a stored value, with unknown or missing as other", () => {
    expect(communityRegionOf("med")).toBe("med");
    expect(communityRegionOf("zzz")).toBe("other");
    expect(communityRegionOf(null)).toBe("other");
  });
});
