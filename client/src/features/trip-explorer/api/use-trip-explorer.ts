import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type {
  TripBulkReassignInput,
  TripFilters,
  TripGroupKey,
  TripSortKey,
} from "@shared/trip-explorer/trip-explorer.contract";
import { saveBlob } from "@/lib/save-blob";
import { reassignInChunks } from "../lib/trip-reassign";
import type { TripListParams } from "../lib/trip-query";
import type { TripExportCounts } from "../lib/trip-export";
import { tripExplorerApi } from "./trip-explorer.api";

export const tripKeys = {
  all: ["trip-explorer"] as const,
  items: (filters: TripFilters, list: TripListParams) => [...tripKeys.all, "items", filters, list] as const,
  summary: (filters: TripFilters, groupBy: TripGroupKey) => [...tripKeys.all, "summary", filters, groupBy] as const,
  board: (filters: TripFilters) => [...tripKeys.all, "board", filters] as const,
  calendar: (filters: TripFilters) => [...tripKeys.all, "calendar", filters] as const,
  options: () => [...tripKeys.all, "options"] as const,
  views: () => [...tripKeys.all, "views"] as const,
};

const STALE_MS = 30_000;

/** One page of rows. The previous page stays on screen while the next one loads. */
export function useTripItems(filters: TripFilters, list: TripListParams, enabled: boolean) {
  return useQuery({
    queryKey: tripKeys.items(filters, list),
    queryFn: () => tripExplorerApi.items(filters, list),
    enabled,
    placeholderData: keepPreviousData,
    staleTime: STALE_MS,
    retry: false,
  });
}

/** Tile counts, totals, groups and charts over the whole filtered set. */
export function useTripSummary(filters: TripFilters, groupBy: TripGroupKey) {
  return useQuery({
    queryKey: tripKeys.summary(filters, groupBy),
    queryFn: () => tripExplorerApi.summary(filters, groupBy),
    placeholderData: keepPreviousData,
    staleTime: STALE_MS,
    retry: false,
  });
}

/** Only fetched while the Board layout is open. */
export function useTripBoard(filters: TripFilters, enabled: boolean) {
  return useQuery({
    queryKey: tripKeys.board(filters),
    queryFn: () => tripExplorerApi.board(filters),
    enabled,
    placeholderData: keepPreviousData,
    staleTime: STALE_MS,
    retry: false,
  });
}

/** Only fetched while the Calendar layout is open. */
export function useTripCalendar(filters: TripFilters, enabled: boolean) {
  return useQuery({
    queryKey: tripKeys.calendar(filters),
    queryFn: () => tripExplorerApi.calendar(filters),
    enabled,
    placeholderData: keepPreviousData,
    staleTime: STALE_MS,
    retry: false,
  });
}

/** Agents, destinations and whether the user may reassign. Changes rarely. */
export function useTripOptions() {
  return useQuery({ queryKey: tripKeys.options(), queryFn: tripExplorerApi.options, staleTime: 5 * 60_000, retry: false });
}

export function useTripViews() {
  return useQuery({ queryKey: tripKeys.views(), queryFn: tripExplorerApi.views, staleTime: STALE_MS, retry: false });
}

export function useSaveTripView() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: tripExplorerApi.saveView,
    onSuccess: () => queryClient.invalidateQueries({ queryKey: tripKeys.views() }),
  });
}

export function useDeleteTripView() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: tripExplorerApi.deleteView,
    onSuccess: () => queryClient.invalidateQueries({ queryKey: tripKeys.views() }),
  });
}

/** Moves deals to another agent, then refreshes every list, board, calendar and total. */
export function useTripReassign() {
  const queryClient = useQueryClient();
  return useMutation({
    // A selection over the server's per-request limit is sent in chunks, one after another.
    mutationFn: (input: TripBulkReassignInput) => reassignInChunks(input, tripExplorerApi.reassign),
    onSettled: () => queryClient.invalidateQueries({ queryKey: tripKeys.all }),
  });
}

export interface TripExportInput {
  filters: TripFilters;
  sort: TripSortKey;
  dir: "asc" | "desc";
  columns: readonly string[];
  ids: readonly string[];
}

/** Downloads the CSV; resolves to what the server says it wrote (row count, and whether its cap cut the file). */
export function useTripExport() {
  return useMutation({
    mutationFn: async (input: TripExportInput): Promise<TripExportCounts> => {
      const { blob, filename, rows, truncated } = await tripExplorerApi.exportCsv(input.filters, input.sort, input.dir, input.columns, input.ids);
      saveBlob(blob, filename);
      return { rows, truncated };
    },
  });
}
