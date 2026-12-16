import type { CommunityAddedFilter } from "../types";

export interface CommunityFilters {
  q: string;
  destination: string;
  added: CommunityAddedFilter;
}

export const DEFAULT_COMMUNITY_FILTERS: CommunityFilters = { q: "", destination: "", added: "all" };

export const COMMUNITY_ADDED_OPTIONS: { value: CommunityAddedFilter; label: string }[] = [
  { value: "not_added", label: "Not added" },
  { value: "added", label: "Added" },
  { value: "all", label: "All" },
];

/** Reads the filters from a location search string ("?q=spain&added=added"). Unknown values fall back to defaults. */
export function parseCommunityFilters(search: string): CommunityFilters {
  const params = new URLSearchParams(search);
  const added = COMMUNITY_ADDED_OPTIONS.find((o) => o.value === params.get("added"))?.value ?? "all";
  return { q: (params.get("q") ?? "").trim(), destination: (params.get("destination") ?? "").trim(), added };
}

/** Query string (no leading "?") holding only the non-default filters. */
export function serialiseCommunityFilters(filters: CommunityFilters): string {
  const params = new URLSearchParams();
  if (filters.q) params.set("q", filters.q);
  if (filters.destination) params.set("destination", filters.destination);
  if (filters.added !== "all") params.set("added", filters.added);
  return params.toString();
}

export function hasActiveCommunityFilters(filters: CommunityFilters): boolean {
  return filters.q !== "" || filters.destination !== "" || filters.added !== "all";
}
