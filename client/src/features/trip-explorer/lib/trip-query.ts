import {
  EMPTY_TRIP_FILTERS,
  TRIP_CREATED_WINDOWS,
  TRIP_GROUP_KEYS,
  TRIP_GUEST_BANDS,
  TRIP_KINDS,
  TRIP_SORT_KEYS,
  TRIP_SOURCES,
  TRIP_TRAVEL_WINDOWS,
  type TripFilters,
  type TripGroupKey,
  type TripKind,
  type TripSortKey,
  type TripSource,
  type TripStatusKey,
} from "@shared/trip-explorer/trip-explorer.contract";

export type TripSortDir = "asc" | "desc";

/** What the list endpoint needs besides the filters. */
export interface TripListParams {
  sort: TripSortKey;
  dir: TripSortDir;
  groupBy: TripGroupKey;
  page: number;
  pageSize: number;
}

function oneOf<T extends string>(list: readonly T[], value: string | null, fallback: T): T {
  return value !== null && (list as readonly string[]).includes(value) ? (value as T) : fallback;
}

function csv(value: string | null): string[] {
  return value ? value.split(",").map((s) => s.trim()).filter(Boolean) : [];
}

function wholePounds(value: string | null): number | null {
  if (value === null || value.trim() === "") return null;
  const n = Number(value);
  return Number.isFinite(n) && n >= 0 ? Math.floor(n) : null;
}

function isStatusKey(value: string): value is TripStatusKey {
  const [kind] = value.split(":");
  return (TRIP_KINDS as readonly string[]).includes(kind ?? "") && value.length > (kind?.length ?? 0) + 1;
}

/**
 * The filters as the contract's query string: only non-default fields are written; arrays are comma lists except
 * `destinations`, which repeats the param (a destination name may hold a comma).
 */
export function filtersToParams(filters: TripFilters): URLSearchParams {
  const p = new URLSearchParams();
  if (filters.kind !== "all") p.set("kind", filters.kind);
  if (filters.statuses.length) p.set("statuses", filters.statuses.join(","));
  if (filters.agentIds.length) p.set("agentIds", filters.agentIds.join(","));
  if (filters.travel !== "any") p.set("travel", filters.travel);
  if (filters.created !== "any") p.set("created", filters.created);
  if (filters.guests !== "any") p.set("guests", filters.guests);
  for (const d of filters.destinations) p.append("destinations", d);
  if (filters.sources.length) p.set("sources", filters.sources.join(","));
  if (filters.priceMin !== null) p.set("priceMin", String(Math.floor(filters.priceMin)));
  if (filters.priceMax !== null) p.set("priceMax", String(Math.floor(filters.priceMax)));
  const q = filters.q.trim();
  if (q) p.set("q", q);
  return p;
}

/** The inverse of `filtersToParams`; unknown values fall back to the default so a bad link never breaks the page. */
export function paramsToFilters(p: URLSearchParams): TripFilters {
  return {
    kind: oneOf<TripKind | "all">(["all", ...TRIP_KINDS], p.get("kind"), "all"),
    statuses: csv(p.get("statuses")).filter(isStatusKey),
    agentIds: csv(p.get("agentIds")),
    travel: oneOf(TRIP_TRAVEL_WINDOWS, p.get("travel"), "any"),
    created: oneOf(TRIP_CREATED_WINDOWS, p.get("created"), "any"),
    guests: oneOf(TRIP_GUEST_BANDS, p.get("guests"), "any"),
    destinations: p.getAll("destinations"),
    sources: csv(p.get("sources")).filter((s): s is TripSource => (TRIP_SOURCES as readonly string[]).includes(s)),
    priceMin: wholePounds(p.get("priceMin")),
    priceMax: wholePounds(p.get("priceMax")),
    q: p.get("q") ?? "",
  };
}

/** A stored view's filters merged over the defaults, so a view saved before a field existed still loads. */
export function normaliseFilters(partial: Partial<TripFilters> | null | undefined): TripFilters {
  return { ...EMPTY_TRIP_FILTERS, ...(partial ?? {}) };
}

function withParams(base: URLSearchParams, extra: Record<string, string>): string {
  for (const [key, value] of Object.entries(extra)) base.set(key, value);
  return base.toString();
}

export function itemsQuery(filters: TripFilters, list: TripListParams): string {
  return withParams(filtersToParams(filters), {
    sort: list.sort,
    dir: list.dir,
    groupBy: list.groupBy,
    page: String(list.page),
    pageSize: String(list.pageSize),
  });
}

export function summaryQuery(filters: TripFilters, groupBy: TripGroupKey): string {
  return withParams(filtersToParams(filters), { groupBy });
}

export function exportQuery(
  filters: TripFilters,
  sort: TripSortKey,
  dir: TripSortDir,
  columns: readonly string[],
  ids: readonly string[] = [],
): string {
  const extra: Record<string, string> = { sort, dir, columns: columns.join(",") };
  if (ids.length) extra.ids = ids.join(",");
  return withParams(filtersToParams(filters), extra);
}

/** The JSON body of POST /export: the same options as exportQuery, so a long selection never has to fit in a URL. */
export function exportBody(
  filters: TripFilters,
  sort: TripSortKey,
  dir: TripSortDir,
  columns: readonly string[],
  ids: readonly string[],
): { filters: TripFilters; sort: TripSortKey; dir: TripSortDir; columns: string[]; ids: string[] } {
  return { filters: { ...filters, q: filters.q.trim() }, sort, dir, columns: [...columns], ids: [...ids] };
}

export function isSortKey(value: string): value is TripSortKey {
  return (TRIP_SORT_KEYS as readonly string[]).includes(value);
}

export function isGroupKey(value: string): value is TripGroupKey {
  return (TRIP_GROUP_KEYS as readonly string[]).includes(value);
}

/** Stable comparison of two filter sets (array order does not matter). */
export function sameFilters(a: TripFilters, b: TripFilters): boolean {
  return filtersToParams(sortedFilters(a)).toString() === filtersToParams(sortedFilters(b)).toString();
}

function sortedFilters(f: TripFilters): TripFilters {
  return {
    ...f,
    statuses: [...f.statuses].sort(),
    agentIds: [...f.agentIds].sort(),
    destinations: [...f.destinations].sort(),
    sources: [...f.sources].sort(),
  };
}
