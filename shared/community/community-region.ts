// The Community posts "type" tiles: a deal's region is derived from its holiday type and its country NAME. Pure, shared by the
// server (computed on every write and stored in community_posts.region) and the client. The country lists are explicit.

export const COMMUNITY_REGION_KEYS = ["med", "car", "usa", "uae", "uk", "lodge", "cruise"] as const;
export type CommunityRegionKey = (typeof COMMUNITY_REGION_KEYS)[number];
export type CommunityRegion = CommunityRegionKey | "other";

/** Tile labels, in tile order ("other" is appended by the feed only when it has posts). */
export const COMMUNITY_REGION_LABELS: Record<CommunityRegion, string> = {
  med: "Mediterranean",
  car: "Caribbean",
  usa: "USA",
  uae: "UAE",
  uk: "UK Break",
  lodge: "Lodges",
  cruise: "Cruises",
  other: "Other",
};

/**
 * Country names (and aliases) per region, written in their normalised form (see normaliseCountryName: lower case, accents,
 * dots and apostrophes removed, "&" as "and", other punctuation as a space).
 */
export const COMMUNITY_REGION_COUNTRIES: Record<Exclude<CommunityRegionKey, "lodge" | "cruise">, readonly string[]> = {
  med: [
    "spain", "portugal", "greece", "turkey", "turkiye", "republic of turkey", "cyprus", "malta", "italy", "croatia", "montenegro",
    "albania", "france", "tunisia", "morocco", "egypt",
    // Scraped deals sometimes put an island group or a resort island in the country field.
    "republic of turkiye", "balearic islands", "balearics", "majorca", "mallorca", "menorca", "ibiza", "canary islands", "canaries",
    "tenerife", "lanzarote", "gran canaria", "fuerteventura", "madeira",
  ],
  car: [
    "barbados", "jamaica", "antigua", "antigua and barbuda", "st lucia", "saint lucia", "dominican republic", "mexico", "cuba",
    "bahamas", "the bahamas", "grenada", "aruba", "turks and caicos", "turks and caicos islands", "st kitts", "saint kitts",
    "st kitts and nevis", "saint kitts and nevis", "tobago", "trinidad", "trinidad and tobago",
  ],
  usa: ["usa", "us", "united states", "united states of america", "the usa", "america"],
  uae: ["uae", "united arab emirates", "the uae", "dubai", "abu dhabi", "ras al khaimah"],
  uk: ["uk", "united kingdom", "great britain", "britain", "gb", "england", "scotland", "wales", "northern ireland"],
};

/** Lower case, accents removed, dots and apostrophes dropped, "&" as "and", any other punctuation as a space, spaces collapsed. */
export function normaliseCountryName(value: string | null | undefined): string {
  return (value ?? "")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/[.'’`]/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

const COUNTRY_TO_REGION: ReadonlyMap<string, CommunityRegionKey> = new Map(
  (Object.entries(COMMUNITY_REGION_COUNTRIES) as [CommunityRegionKey, readonly string[]][]).flatMap(([region, names]) =>
    names.map((name): [string, CommunityRegionKey] => [name, region]),
  ),
);

/**
 * The tile a deal belongs to. The holiday type wins: a name with "cruise" is Cruises, one with "hot tub" or "lodge" is Lodges.
 * Otherwise the country name picks the region; anything not listed (or no country) is "other".
 */
export function communityRegionFor(country: string | null | undefined, holidayTypeName?: string | null): CommunityRegion {
  const type = (holidayTypeName ?? "").toLowerCase();
  if (type.includes("cruise")) return "cruise";
  if (type.includes("hot tub") || type.includes("lodge")) return "lodge";
  return COUNTRY_TO_REGION.get(normaliseCountryName(country)) ?? "other";
}

/** Label of a stored region; a missing or unknown value reads as "Other". */
export function communityRegionOf(value: string | null | undefined): CommunityRegion {
  return (COMMUNITY_REGION_KEYS as readonly string[]).includes(value ?? "") ? (value as CommunityRegionKey) : "other";
}
