import { clampPage } from "@/lib/paging";
import { DEPARTURE_LIST_LIMITS } from "@shared/departures/departures-list.contract";
import type { BalancesPageParams, TicketsPageParams } from "../types";
import { ALL_OPTION } from "./ticket-rows";

export const PAGE_SIZE = DEPARTURE_LIST_LIMITS.pageSize;
/** How long typing must pause before the search is sent. */
export const SEARCH_DEBOUNCE_MS = 300;
/** Longest search text the server accepts. */
export const SEARCH_MAX_LENGTH = DEPARTURE_LIST_LIMITS.maxQuery;

type QueryParams = Record<string, string | number>;

/** The search as it is keyed and sent: trimmed and capped at what the server accepts. */
export function normalizeQuery(q: string): string {
  return q.trim().slice(0, SEARCH_MAX_LENGTH);
}

function common(p: { branchId?: string; show: string; q: string; page: number }): QueryParams {
  const q = normalizeQuery(p.q);
  return {
    show: p.show,
    page: p.page,
    pageSize: PAGE_SIZE,
    ...(q ? { q } : {}),
    ...(p.branchId ? { branchId: p.branchId } : {}),
  };
}

/** The query string of GET /departures/tickets: the search is trimmed, "all" sends no operator. */
export function ticketsQueryParams(p: TicketsPageParams): QueryParams {
  return { ...common(p), ...(p.operator !== ALL_OPTION ? { operator: p.operator } : {}) };
}

/** The query string of GET /departures/balances. */
export function balancesQueryParams(p: BalancesPageParams): QueryParams {
  return { ...common(p), ...(p.supplier !== ALL_OPTION ? { supplier: p.supplier } : {}) };
}

/** The page to show after a refetch: kept, unless the list now ends before it (then the last page). */
export function pageAfterRefetch(page: number, total: number): number {
  return clampPage(page, total, PAGE_SIZE);
}

/**
 * Whether the visible page should be read once more after the counts settled: the counts sync the whole scope, a page read
 * syncs only its own rows, so `total` and the counts can differ until the page is read again. Once per scope key, so the
 * refetch (and the counts' own later refetches) never loop.
 */
export function shouldResyncPage(doneKey: string | null, key: string, factsSettled: boolean): boolean {
  return factsSettled && doneKey !== key;
}
