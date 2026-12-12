import { keepPreviousData, useMutation, useQuery, useQueryClient, type QueryClient } from "@tanstack/react-query";
import { useCurrentUser } from "@/hooks/queries";
import { useToast } from "@/hooks/use-toast";
import { requestErrorMessage } from "@/lib/request-error";
import { applyCheck } from "../lib/checks";
import { normalizeQuery } from "../lib/list-params";
import type {
  BalancesPageParams,
  DepartureCheckKey,
  DepartureFacets,
  DepartureListParams,
  DeparturePage,
  DepartureRow,
  DepartureSummary,
  TicketsPageParams,
} from "../types";
import { departuresApi } from "./departures.api";

export const departuresKeys = {
  all: ["departures"] as const,
  lists: () => [...departuresKeys.all, "list"] as const,
  list: (params: DepartureListParams) => [...departuresKeys.lists(), { from: params.from ?? null, to: params.to ?? null, branchId: params.branchId ?? null, limit: params.limit ?? null }] as const,
  ticketPages: () => [...departuresKeys.all, "tickets-page"] as const,
  ticketsPage: (p: TicketsPageParams) =>
    [...departuresKeys.ticketPages(), { branchId: p.branchId ?? null, show: p.show, q: normalizeQuery(p.q), operator: p.operator, page: p.page }] as const,
  balancePages: () => [...departuresKeys.all, "balances-page"] as const,
  balancesPage: (p: BalancesPageParams) =>
    [...departuresKeys.balancePages(), { branchId: p.branchId ?? null, show: p.show, q: normalizeQuery(p.q), supplier: p.supplier, page: p.page }] as const,
  facetsAll: () => [...departuresKeys.all, "facets"] as const,
  facets: (branchId?: string) => [...departuresKeys.facetsAll(), branchId ?? null] as const,
  summaries: () => [...departuresKeys.all, "summary"] as const,
  summary: (days: number, branchId?: string) => [...departuresKeys.summaries(), days, branchId ?? null] as const,
  setCheck: () => [...departuresKeys.all, "setCheck"] as const,
};

export function useDepartures(params: DepartureListParams = {}) {
  return useQuery<DepartureRow[]>({
    queryKey: departuresKeys.list(params),
    queryFn: () => departuresApi.list(params),
    placeholderData: keepPreviousData,
    retry: false,
  });
}

/** One page of the Tickets list. The previous page stays on screen while the next one loads. */
export function useTicketsPage(params: TicketsPageParams) {
  return useQuery<DeparturePage>({
    queryKey: departuresKeys.ticketsPage(params),
    queryFn: () => departuresApi.ticketsPage(params),
    placeholderData: keepPreviousData,
    retry: false,
  });
}

/** One page of the Balances list. The previous page stays on screen while the next one loads. */
export function useBalancesPage(params: BalancesPageParams) {
  return useQuery<DeparturePage>({
    queryKey: departuresKeys.balancesPage(params),
    queryFn: () => departuresApi.balancesPage(params),
    placeholderData: keepPreviousData,
    retry: false,
  });
}

/** Tab badges, status-line counts and dropdown options over the whole scope (never narrowed by search or page). */
export function useDepartureFacets(branchId?: string) {
  return useQuery<DepartureFacets>({
    queryKey: departuresKeys.facets(branchId),
    queryFn: () => departuresApi.facets(branchId),
    placeholderData: keepPreviousData,
    retry: false,
  });
}

export function useDepartureSummary(days: number, branchId?: string) {
  return useQuery<DepartureSummary>({
    queryKey: departuresKeys.summary(days, branchId),
    queryFn: () => departuresApi.summary(days, branchId),
    retry: false,
  });
}

export interface SetCheckVars {
  bookingId: string;
  key: DepartureCheckKey;
  value: boolean;
  /** For the "marked completed" toast. */
  clientName: string;
}

interface Previous {
  bookingId: string;
  row: DepartureRow | undefined;
}

function replaceRow(rows: DepartureRow[] | undefined, bookingId: string, next: (r: DepartureRow) => DepartureRow) {
  return rows?.map((r) => (r.bookingId === bookingId ? next(r) : r));
}

function replaceInPage(page: DeparturePage | undefined, bookingId: string, next: (r: DepartureRow) => DepartureRow) {
  return page ? { ...page, rows: replaceRow(page.rows, bookingId, next) ?? page.rows } : page;
}

/** Applies `next` to one booking in every cached list: the bare lists (dashboard) and both paged lists. */
function updateCachedRow(queryClient: QueryClient, bookingId: string, next: (r: DepartureRow) => DepartureRow) {
  queryClient.setQueriesData<DepartureRow[]>({ queryKey: departuresKeys.lists() }, (rows) => replaceRow(rows, bookingId, next));
  queryClient.setQueriesData<DeparturePage>({ queryKey: departuresKeys.ticketPages() }, (page) => replaceInPage(page, bookingId, next));
  queryClient.setQueriesData<DeparturePage>({ queryKey: departuresKeys.balancePages() }, (page) => replaceInPage(page, bookingId, next));
}

function findCachedRow(queryClient: QueryClient, bookingId: string): DepartureRow | undefined {
  for (const [, rows] of queryClient.getQueriesData<DepartureRow[]>({ queryKey: departuresKeys.lists() })) {
    const hit = rows?.find((r) => r.bookingId === bookingId);
    if (hit) return hit;
  }
  for (const key of [departuresKeys.ticketPages(), departuresKeys.balancePages()]) {
    for (const [, page] of queryClient.getQueriesData<DeparturePage>({ queryKey: key })) {
      const hit = page?.rows.find((r) => r.bookingId === bookingId);
      if (hit) return hit;
    }
  }
  return undefined;
}

/**
 * One tick: optimistic across every cached list, rolled back for that row only if the server refuses. Afterwards the
 * paged lists and the counts are read again, so a row that no longer matches Show leaves the page.
 */
export function useSetDepartureCheck() {
  const queryClient = useQueryClient();
  const { data: me } = useCurrentUser();
  const { toast } = useToast();
  const mutationKey = departuresKeys.setCheck();

  return useMutation<DepartureRow, unknown, SetCheckVars, Previous>({
    mutationKey,
    mutationFn: ({ bookingId, key, value }) => departuresApi.setCheck(bookingId, key, value),
    onMutate: async ({ bookingId, key, value }) => {
      await Promise.all([
        queryClient.cancelQueries({ queryKey: departuresKeys.lists() }),
        queryClient.cancelQueries({ queryKey: departuresKeys.ticketPages() }),
        queryClient.cancelQueries({ queryKey: departuresKeys.balancePages() }),
      ]);
      const actor = { id: me?.id ?? null, name: me?.name ?? null };
      const now = new Date();
      const row = findCachedRow(queryClient, bookingId);
      updateCachedRow(queryClient, bookingId, (r) => applyCheck(r, key, value, actor, now));
      return { bookingId, row };
    },
    onError: (err, _vars, previous) => {
      if (previous?.row) {
        const { checks, lastChange } = previous.row;
        updateCachedRow(queryClient, previous.bookingId, (r) => ({ ...r, checks, lastChange }));
      }
      toast({ title: "Couldn't save that tick", description: requestErrorMessage(err, "Please try again."), variant: "destructive" });
    },
    onSuccess: (row, vars) => {
      updateCachedRow(queryClient, row.bookingId, () => row);
      if (vars.key === "completed" && vars.value) toast({ title: `${vars.clientName} marked completed` });
      if (row.notice) toast({ title: row.notice });
    },
    onSettled: () => {
      void queryClient.invalidateQueries({ queryKey: departuresKeys.summaries() });
      // Refetch the lists and counts only when the last overlapping tick has finished, so a slow response can't overwrite a newer tick.
      if (queryClient.isMutating({ mutationKey }) === 1) {
        void queryClient.invalidateQueries({ queryKey: departuresKeys.lists() });
        void queryClient.invalidateQueries({ queryKey: departuresKeys.ticketPages() });
        void queryClient.invalidateQueries({ queryKey: departuresKeys.balancePages() });
        void queryClient.invalidateQueries({ queryKey: departuresKeys.facetsAll() });
      }
    },
  });
}
