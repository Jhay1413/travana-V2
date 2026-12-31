import { COMMUNITY_REGION_LABELS, communityRegionFor, type CommunityRegion } from "@shared/community/community-region";
import type { SocialBoardFacets } from "@shared/social/social-board.contract";
import { REGION_COLOURS, regionColours, regionTileModels } from "@/components/shared/post-board/facets";
import type { FreeQuoteStatusCounts } from "@/features/quote/api/quote.api";
import type { EnrichedQuote } from "@/features/quote/types";
import { mergeStatusCounts } from "@/features/social/lib/general-post";
import { STATUS_META } from "@/features/social/lib/post-status";
import { getHotelName, isCruiseQuote, isLodgeQuote } from "@/features/social/lib/quote-card-fields";
import type { GeneralPostStatusCounts } from "@/features/social/api/social-post.api";
import { MONTHS, gbpWhole, postsText } from "@/components/shared/post-board/format";
import type { CardField } from "./card-fields";
import { buildGeneralBoardQuery, generalPostsFit, isWhenActive, statusChipCount, STATUS_FILTERS, type GridFilters, type StatusFilter, type TagFilter, type WhenFilter } from "./grid-filters";

/** Pure view logic of the Social posts board: tiles, pills, counts and what a card shows. */

export const WHEN_OPTIONS: { value: WhenFilter; label: string }[] = [
  { value: "all", label: "All scheduled" },
  { value: "today", label: "Today" },
  { value: "week", label: "Next 7 days" },
  { value: "month", label: "This month" },
  { value: "custom", label: "Custom range" },
];

export const SHOW_OPTIONS: { value: Exclude<TagFilter, "any">; label: string }[] = [
  { value: "portal", label: "Add to Portal" },
  { value: "featured", label: "Featured deal" },
];

// Type tiles

/**
 * General posts to add to "All types". Pressing that tile clears the types and destinations; a picked
 * destination narrows every tile's count, so no general post is counted then.
 */
export function allTypesGeneralCount(
  filters: GridFilters,
  tagNames: readonly string[],
  generalCounts: GeneralPostStatusCounts | undefined,
): number {
  if (!generalCounts || !generalPostsFit(filters, tagNames) || filters.dests.length > 0 || filters.status === "not_generated") return 0;
  return filters.status === "all" ? generalCounts.total : generalCounts[filters.status];
}

/** The tile row. Before the facets arrive only "All types" shows, without a number. */
export function typeTiles(facets: SocialBoardFacets | undefined, selected: readonly CommunityRegion[], generalCount: number) {
  return regionTileModels(facets?.types, selected, generalCount).map((tile) => ({
    ...tile,
    countText: facets ? tile.countText : "\u00a0",
    faded: !!facets && tile.count === 0 && !tile.on,
    colours: regionColours(tile.key),
    testId: `tile-region-${tile.key}`,
  }));
}

// Status options

const statusLabel = (status: StatusFilter): string => (status === "all" ? "All posts" : STATUS_META[status].plural);

/** The status counts of the panel: the quote posts, plus the general posts when the other filters allow them. */
export function boardStatusCounts(
  filters: GridFilters,
  tagNames: readonly string[],
  facets: SocialBoardFacets | undefined,
  generalCounts: GeneralPostStatusCounts | undefined,
): FreeQuoteStatusCounts | undefined {
  if (!facets) return undefined;
  const { all, ...rest } = facets.statuses;
  const fits = generalPostsFit(filters, tagNames) && filters.types.length === 0 && filters.dests.length === 0;
  return mergeStatusCounts({ total: all, ...rest }, fits ? generalCounts : undefined);
}

export function statusOptions(selected: StatusFilter, counts: FreeQuoteStatusCounts | undefined) {
  return STATUS_FILTERS.map((key) => ({
    key,
    option: { label: statusLabel(key), on: key === selected, count: counts ? statusChipCount(key, counts) : undefined },
    testId: `chip-status-${key}`,
  }));
}

/** Pressing the active status goes back to All posts. */
export function pickStatus(current: StatusFilter, picked: StatusFilter): StatusFilter {
  return current === picked ? "all" : picked;
}

// ── Pills ─────────────────────────────────────────────────────────────────────────────────────────

export interface BoardPill {
  key: "status" | "types" | "dests" | "when" | "show" | "tag" | "q";
  value: string;
  label: string;
  aria: string;
}

/** "5 Jan 2027" from "2027-01-05". */
function dayLabel(iso: string): string {
  const [y, m, d] = iso.split("-").map(Number);
  return `${d} ${MONTHS[m - 1]} ${y}`;
}

const pill = (key: BoardPill["key"], value: string, label: string): BoardPill => ({ key, value, label, aria: `Remove filter: ${label}` });

/** One pill for every filter that is narrowing the list. A custom range with missing or bad dates narrows nothing. */
export function boardPills(filters: GridFilters, tagNames: readonly string[]): BoardPill[] {
  const pills: BoardPill[] = [];
  if (filters.status !== "all") pills.push(pill("status", filters.status, statusLabel(filters.status)));
  for (const type of filters.types) pills.push(pill("types", type, COMMUNITY_REGION_LABELS[type]));
  for (const dest of filters.dests) pills.push(pill("dests", dest, dest));
  if (isWhenActive(filters)) {
    const label =
      filters.when === "custom"
        ? `${dayLabel(filters.from)} to ${dayLabel(filters.to)}`
        : (WHEN_OPTIONS.find((o) => o.value === filters.when)?.label ?? filters.when);
    pills.push(pill("when", filters.when, label));
  }
  if (filters.tag !== "any") pills.push(pill("show", filters.tag, SHOW_OPTIONS.find((o) => o.value === filters.tag)?.label ?? filters.tag));
  for (const name of tagNames) pills.push(pill("tag", name, name));
  if (filters.q) pills.push({ key: "q", value: filters.q, label: `“${filters.q}”`, aria: "Clear the search" });
  return pills;
}

export interface BoardSelection {
  filters: GridFilters;
  tagNames: string[];
}

export function removeBoardPill({ filters, tagNames }: BoardSelection, removed: BoardPill): BoardSelection {
  switch (removed.key) {
    case "status":
      return { filters: { ...filters, status: "all" }, tagNames };
    case "types":
      return { filters: { ...filters, types: filters.types.filter((v) => v !== removed.value) }, tagNames };
    case "dests":
      return { filters: { ...filters, dests: filters.dests.filter((v) => v !== removed.value) }, tagNames };
    case "when":
      return { filters: { ...filters, when: "all", from: "", to: "" }, tagNames };
    case "show":
      return { filters: { ...filters, tag: "any" }, tagNames };
    case "q":
      return { filters: { ...filters, q: "" }, tagNames };
    case "tag":
      return { filters, tagNames: tagNames.filter((name) => name !== removed.value) };
  }
}

// ── Counts and paging ─────────────────────────────────────────────────────────────────────────────

/** Posts matching every filter: the quote posts plus the matching general posts; undefined while a count loads. */
export function knownTotal(
  filters: GridFilters,
  tagNames: readonly string[],
  quoteTotal: number | undefined,
  generalCounts: GeneralPostStatusCounts | undefined,
): number | undefined {
  if (quoteTotal === undefined) return undefined;
  if (!buildGeneralBoardQuery(filters, tagNames).enabled) return quoteTotal;
  if (!generalCounts) return undefined;
  const general = filters.status === "all" || filters.status === "not_generated" ? generalCounts.total : generalCounts[filters.status];
  return quoteTotal + general;
}

export function resultHeading(total: number | undefined, shown: number): string {
  return total === undefined ? `${shown} shown` : postsText(total);
}

/**
 * "Show 12 more" when the size of the next page is known, else "Show more". General posts load first, so while
 * some of them are left the next page holds only those.
 */
export function moreLabel(input: { total: number | undefined; shown: number; generalLeft: number | undefined; pageSize: number }): string {
  const { total, shown, generalLeft, pageSize } = input;
  if (total === undefined) return "Show more";
  const left = generalLeft !== undefined && generalLeft > 0 ? generalLeft : total - shown;
  return left > 0 ? `Show ${Math.min(pageSize, left)} more` : "Show more";
}

// ── Quote tags ────────────────────────────────────────────────────────────────────────────────────

export const TAGS_TOP = 8;

/** Picked tags first. Without a search only the top 8 show (all with "Show all"); a search lists every match. */
export function tagModel(available: readonly string[], selected: readonly string[], search: string, showAll: boolean) {
  const q = search.trim().toLowerCase();
  const names = Array.from(new Set([...selected, ...available]));
  const ordered = [...names.filter((n) => selected.includes(n)), ...names.filter((n) => !selected.includes(n))];
  const matches = q ? ordered.filter((n) => n.toLowerCase().includes(q)) : ordered;
  return {
    options: (showAll || q ? matches : matches.slice(0, TAGS_TOP)).map((name) => ({ value: name, label: name, on: selected.includes(name) })),
    total: names.length,
    hasMore: !q && names.length > TAGS_TOP,
    moreLabel: showAll ? "Show fewer" : `Show all ${names.length}`,
  };
}

// ── Cards ─────────────────────────────────────────────────────────────────────────────────────────

/**
 * The big place name on a quote card's art, with the hotel (or ship, or lodge) under it. Without a place the name
 * takes its spot; with neither it is empty (the title is already the card's headline).
 */
export function cardPlace(q: EnrichedQuote): { place: string; hotel: string | null } {
  const found = isCruiseQuote(q) ? (q.cruises?.[0]?.ship ?? "") : getHotelName(q);
  const name = found === "—" ? "" : found;
  const place = q.destination_name || q.country_name || q.park_name || name;
  return { place, hotel: name && name !== place ? name : null };
}

/** The art's price box: the per-person price, else the sale price; null when there is neither. */
export function cardPrice(q: EnrichedQuote): { amount: string; perPerson: boolean } | null {
  const perPerson = parseFloat(q.price_per_person ?? "");
  if (perPerson > 0) return { amount: gbpWhole(perPerson), perPerson: true };
  const total = parseFloat(q.sales_price ?? "");
  return total > 0 ? { amount: gbpWhole(total), perPerson: false } : null;
}

/** The card's fields as fact chips; empty ones are left out. */
export function cardFacts(fields: CardField[]): string[] {
  return fields
    .filter((f) => f.value !== "—")
    .map((f) => {
      if (f.label === "Nights") return `${f.value} ${f.value === "1" ? "night" : "nights"}`;
      if (f.label === "Departing") return `From ${f.value}`;
      return f.value;
    });
}

/** The art colours of a card without a photo: those of its holiday type, as on the tiles. */
export function cardColours(q: EnrichedQuote | null): [string, string] {
  if (!q) return ["#64748B", "#1F2D44"];
  if (isCruiseQuote(q)) return REGION_COLOURS.cruise;
  if (isLodgeQuote(q)) return REGION_COLOURS.lodge;
  return REGION_COLOURS[communityRegionFor(q.country_name, q.holiday_type_name)];
}

