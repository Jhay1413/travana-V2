import { joinListParam, splitListParam } from "@shared/community/community-list-param";
import {
  COMMUNITY_PRICE_BUCKETS,
  COMMUNITY_PRICE_KEYS,
  COMMUNITY_SORT_KEYS,
  COMMUNITY_WHEN_KEYS,
  COMMUNITY_WHO_FOR,
  type CommunityPriceKey,
  type CommunitySort,
  type CommunityWhen,
} from "@shared/community/community-feed.contract";
import type { CommunityFeedFilters, DealFinderOwner } from "../types";

/** The longest search the boards send (the search box stops there too). */
export const MAX_SEARCH_LENGTH = 100;

export const PAGE_SIZE = 24;

/** The filters of the Community posts boards. Every list is a set of picked values (empty = no filter on it). */
export interface FeedFilters {
  when: CommunityWhen;
  regions: string[];
  dests: string[];
  price: CommunityPriceKey[];
  board: string[];
  who: string[];
  from: string[];
  q: string;
  sort: CommunitySort;
  /** Deal finder board only ("mine" = just their own deals); the agency board never sets it. */
  owner: DealFinderOwner;
}

export const DEFAULT_FEED_FILTERS: FeedFilters = { when: "all", regions: [], dests: [], price: [], board: [], who: [], from: [], q: "", sort: "new", owner: "all" };

const WHEN_LABELS: Record<CommunityWhen, string> = { today: "Today", yesterday: "Yesterday", week: "This week", all: "All posts" };
const SORT_LABELS: Record<CommunitySort, string> = { new: "Newest first", price: "Lowest price", soon: "Departing soonest" };

export const WHEN_TABS: { key: CommunityWhen; label: string }[] = COMMUNITY_WHEN_KEYS.map((key) => ({ key, label: WHEN_LABELS[key] }));

export const PRICE_BUCKETS: { key: CommunityPriceKey; label: string }[] = COMMUNITY_PRICE_BUCKETS.map((b) => ({ key: b.key, label: b.label }));

export const SORT_OPTIONS: { key: CommunitySort; label: string }[] = COMMUNITY_SORT_KEYS.map((key) => ({ key, label: SORT_LABELS[key] }));

/** "Who it's for" values, in the order the panel lists them. */
export const WHO_FOR_VALUES = COMMUNITY_WHO_FOR;

type ListKey = "regions" | "dests" | "price" | "board" | "who" | "from";
const LIST_KEYS: ListKey[] = ["regions", "dests", "price", "board", "who", "from"];

/** Parses one list parameter (commas inside a value are escaped as "\,"), dropping repeats. */
function parseList(value: string | null): string[] {
  return value ? Array.from(new Set(splitListParam(value))) : [];
}

/** Reads the filters from a location search string ("?when=week&regions=med,car"). Unknown values fall back to the defaults. */
export function parseFeedFilters(search: string): FeedFilters {
  const params = new URLSearchParams(search);
  const when = WHEN_TABS.find((t) => t.key === params.get("when"))?.key ?? "all";
  const sort = SORT_OPTIONS.find((s) => s.key === params.get("sort"))?.key ?? "new";
  const priceKeys = new Set<string>(COMMUNITY_PRICE_KEYS);
  return {
    owner: params.get("owner") === "mine" ? "mine" : "all",
    when,
    regions: parseList(params.get("regions")),
    dests: parseList(params.get("dests")),
    price: parseList(params.get("price")).filter((k): k is CommunityPriceKey => priceKeys.has(k)),
    board: parseList(params.get("board")),
    who: parseList(params.get("who")),
    from: parseList(params.get("from")),
    q: (params.get("q") ?? "").trim().slice(0, MAX_SEARCH_LENGTH),
    sort,
  };
}

/** The non-default filters as params (lists comma-joined). Shared by the page URL and the API query. */
function filterParams(filters: CommunityFeedFilters): Record<string, string> {
  const out: Record<string, string> = {};
  if (filters.when && filters.when !== "all") out.when = filters.when;
  for (const key of LIST_KEYS) {
    const list = filters[key];
    if (list && list.length > 0) out[key] = joinListParam(list);
  }
  const q = filters.q?.trim();
  if (q) out.q = q.slice(0, MAX_SEARCH_LENGTH);
  if (filters.sort && filters.sort !== "new") out.sort = filters.sort;
  return out;
}

/** Query string (no leading "?") holding only the non-default filters. */
export function serialiseFeedFilters(filters: FeedFilters): string {
  const params = filterParams(filters);
  if (filters.owner === "mine") params.owner = "mine";
  return new URLSearchParams(params).toString();
}

/** API query params: the non-default filters plus the page. */
export function buildFeedQuery(filters: CommunityFeedFilters, page: number, pageSize: number): Record<string, string | number> {
  return { page, pageSize, ...filterParams(filters) };
}

/**
 * The filters a location search string asks for when they differ from the current ones (Back / Forward, a menu link),
 * else null. Comparing the serialised forms keeps our own URL updates from echoing back.
 */
export function filtersFromSearchChange(search: string, current: FeedFilters): FeedFilters | null {
  const next = parseFeedFilters(search);
  return serialiseFeedFilters(next) === serialiseFeedFilters(current) ? null : next;
}

/** Adds the value to the list, or removes it when it is already there. */
export function toggleValue<T extends string>(list: readonly T[], value: T): T[] {
  return list.includes(value) ? list.filter((v) => v !== value) : [...list, value];
}

export interface FeedPill {
  /** Which filter the pill removes. */
  key: "when" | ListKey | "q";
  value: string;
  label: string;
  aria: string;
}

const WHEN_PILL: Record<Exclude<CommunityWhen, "all">, string> = { today: "Today", yesterday: "Yesterday", week: "This week" };

/** The removable pills under the result count, in the design's order. `regionLabels` maps a tile key to its label. */
export function feedPills(filters: FeedFilters, regionLabels: Record<string, string> = {}): FeedPill[] {
  const pills: FeedPill[] = [];
  if (filters.when !== "all") pills.push({ key: "when", value: filters.when, label: WHEN_PILL[filters.when], aria: "Remove the date filter" });
  for (const key of filters.regions) pills.push({ key: "regions", value: key, label: regionLabels[key] ?? key, aria: `Remove filter: ${regionLabels[key] ?? key}` });
  for (const value of filters.dests) pills.push({ key: "dests", value, label: value, aria: `Remove filter: ${value}` });
  for (const key of filters.price) {
    const label = PRICE_BUCKETS.find((b) => b.key === key)?.label ?? key;
    pills.push({ key: "price", value: key, label, aria: `Remove filter: ${label}` });
  }
  for (const key of ["board", "who", "from"] as const) {
    for (const value of filters[key]) pills.push({ key, value, label: value, aria: `Remove filter: ${value}` });
  }
  if (filters.q) pills.push({ key: "q", value: filters.q, label: `“${filters.q}”`, aria: "Clear the search" });
  return pills;
}

/** The filters without the pill's value. */
export function removePill(filters: FeedFilters, pill: FeedPill): FeedFilters {
  const keep = (list: string[]): string[] => list.filter((v) => v !== pill.value);
  switch (pill.key) {
    case "when":
      return { ...filters, when: "all" };
    case "q":
      return { ...filters, q: "" };
    case "regions":
      return { ...filters, regions: keep(filters.regions) };
    case "dests":
      return { ...filters, dests: keep(filters.dests) };
    case "price":
      return { ...filters, price: filters.price.filter((v) => v !== pill.value) };
    case "board":
      return { ...filters, board: keep(filters.board) };
    case "who":
      return { ...filters, who: keep(filters.who) };
    case "from":
      return { ...filters, from: keep(filters.from) };
  }
}

/** Everything cleared except the sort (as the design's "Clear all" leaves it) and whose deals are shown. */
export function clearFeedFilters(filters: FeedFilters): FeedFilters {
  return { ...DEFAULT_FEED_FILTERS, sort: filters.sort, owner: filters.owner };
}
