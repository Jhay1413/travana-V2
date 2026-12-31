/** Filter tiles and facet options shared by the post boards (Community posts, Social posts). */
import { splitListParam } from "@shared/community/community-list-param";
import { COMMUNITY_REGION_KEYS, type CommunityRegion } from "@shared/community/community-region";
import { postsText } from "./format";

export interface FacetValue {
  value: string;
  count: number;
}

export interface TypeFacet {
  key: string;
  label: string;
  count: number;
}

/** Parses one list parameter (commas inside a value are escaped as "\,"), dropping repeats. */
export function parseList(value: string | null): string[] {
  return value ? Array.from(new Set(splitListParam(value))) : [];
}

/** Adds the value to the list, or removes it when it is already there. */
export function toggleValue<T extends string>(list: readonly T[], value: T): T[] {
  return list.includes(value) ? list.filter((v) => v !== value) : [...list, value];
}

/** Gradient colours of a holiday-type tile and of the art on a card without a photo. */
export const REGION_COLOURS: Record<CommunityRegion | "all", [string, string]> = {
  all: ["#F59E0B", "#B45309"],
  med: ["#0EA5E9", "#1D4ED8"],
  car: ["#14B8A6", "#0E7490"],
  usa: ["#EF4444", "#1E3A8A"],
  uae: ["#F59E0B", "#B45309"],
  uk: ["#64748B", "#1F2D44"],
  lodge: ["#65A30D", "#14532D"],
  cruise: ["#6366F1", "#1E1B4B"],
  other: ["#94A3B8", "#475569"],
};

export function regionColours(key: string): [string, string] {
  if (key === "all") return REGION_COLOURS.all;
  return (COMMUNITY_REGION_KEYS as readonly string[]).includes(key) ? REGION_COLOURS[key as CommunityRegion] : REGION_COLOURS.other;
}

export interface RegionTileModel {
  key: string;
  label: string;
  count: number;
  /** "12 posts" */
  countText: string;
  on: boolean;
}

/**
 * "All types" first (the sum of the types, which don't overlap, plus any posts that have no type), then every
 * type the server lists.
 */
export function regionTileModels(regions: TypeFacet[] | undefined, selected: readonly string[], untyped = 0): RegionTileModel[] {
  const list = regions ?? [];
  const total = list.reduce((sum, r) => sum + r.count, untyped);
  const tiles: RegionTileModel[] = [{ key: "all", label: "All types", count: total, countText: postsText(total), on: selected.length === 0 }];
  for (const r of list) tiles.push({ key: r.key, label: r.label, count: r.count, countText: postsText(r.count), on: selected.includes(r.key) });
  return tiles;
}

export interface FacetOption {
  value: string;
  label: string;
  count: number;
  on: boolean;
  /** No posts and not picked: shown dimmed and not clickable. */
  off: boolean;
}

function option(value: string, label: string, count: number, selected: readonly string[]): FacetOption {
  const on = selected.includes(value);
  return { value, label, count, on, off: count === 0 && !on };
}

/**
 * Options for a facet: the server's values, plus any picked value the server no longer lists (count 0, so it
 * can still be unticked), plus the `fixed` values the panel always shows (count 0 when missing).
 */
export function facetOptions(values: FacetValue[] | undefined, selected: readonly string[], fixed: readonly string[] = []): FacetOption[] {
  const counts = new Map<string, number>();
  for (const v of fixed) counts.set(v, 0);
  for (const v of values ?? []) counts.set(v.value, v.count);
  for (const v of selected) if (!counts.has(v)) counts.set(v, 0);
  return Array.from(counts, ([value, count]) => option(value, value, count, selected));
}

/** Top places shown before "Show all". */
export const DESTINATION_TOP = 8;

export interface DestinationModel {
  options: FacetOption[];
  total: number;
  /** "In Mediterranean, USA" or "42 places". */
  note: string;
  hasMore: boolean;
  moreLabel: string;
}

/**
 * The Destination group: picked places first, then most posts, then name. Without a search only the top 8
 * show (all of them once "Show all" is on); a search lists every match and hides the toggle.
 */
export function destinationModel(
  values: FacetValue[] | undefined,
  selected: readonly string[],
  search: string,
  showAll: boolean,
  pickedRegionLabels: string[],
): DestinationModel {
  const q = search.trim().toLowerCase();
  const all = facetOptions(values, selected).sort((a, b) => Number(b.on) - Number(a.on) || b.count - a.count || a.value.localeCompare(b.value));
  const matches = q ? all.filter((o) => o.value.toLowerCase().includes(q)) : all;
  const options = showAll || q ? matches : matches.slice(0, DESTINATION_TOP);
  return {
    options,
    total: all.length,
    note: pickedRegionLabels.length > 0 ? `In ${pickedRegionLabels.join(", ")}` : `${all.length} places`,
    hasMore: !q && all.length > DESTINATION_TOP,
    moreLabel: showAll ? "Show fewer" : `Show all ${all.length}`,
  };
}
