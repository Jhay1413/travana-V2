import { useCallback, useEffect, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { departuresKeys } from "../api/use-departures";
import { pageAfterRefetch, shouldResyncPage } from "../lib/list-params";

/** The value, once it has stopped changing for `ms`. */
export function useDebouncedValue<T>(value: T, ms: number): T {
  const [settled, setSettled] = useState(value);
  useEffect(() => {
    const id = window.setTimeout(() => setSettled(value), ms);
    return () => window.clearTimeout(id);
  }, [value, ms]);
  return settled;
}

/**
 * The page number of a list, back on page 1 whenever `filterKey` (Show, search, dropdown, shop) changes. Derived from
 * the key, so no request goes out for the new filter on the old page.
 */
export function usePageFor(filterKey: string): readonly [number, (page: number) => void] {
  const [state, setState] = useState({ key: filterKey, page: 1 });
  // A changed key forgets the old page for good (going back to an earlier filter starts at page 1 too). Setting state
  // while rendering makes React render again before anything reaches the screen or the network.
  if (state.key !== filterKey) setState({ key: filterKey, page: 1 });
  const page = state.key === filterKey ? state.page : 1;
  const setPage = useCallback((next: number) => setState({ key: filterKey, page: next }), [filterKey]);
  return [page, setPage] as const;
}

/**
 * The counts sync every booking in scope on the server, a page read only its own. So when the counts first settle for a
 * shop, the visible page is read once more and `total` agrees with them. Ticks refetch both together already.
 */
export function useResyncPagesOnce(scopeKey: string, factsSettled: boolean): void {
  const queryClient = useQueryClient();
  const done = useRef<string | null>(null);
  useEffect(() => {
    if (!shouldResyncPage(done.current, scopeKey, factsSettled)) return;
    done.current = scopeKey;
    void queryClient.invalidateQueries({ queryKey: departuresKeys.ticketPages(), refetchType: "active" });
    void queryClient.invalidateQueries({ queryKey: departuresKeys.balancePages(), refetchType: "active" });
  }, [scopeKey, factsSettled, queryClient]);
}

/** When a refetch leaves the current page past the end (a tick moved the last row away), step back to the last page. */
export function useClampPage(total: number | undefined, settled: boolean, page: number, setPage: (page: number) => void): void {
  useEffect(() => {
    if (total === undefined || !settled) return;
    const next = pageAfterRefetch(page, total);
    if (next !== page) setPage(next);
  }, [total, settled, page, setPage]);
}
