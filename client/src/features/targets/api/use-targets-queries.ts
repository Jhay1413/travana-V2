import { useQuery } from "@tanstack/react-query";
import { targetsYearApi } from "./targets.api";
import type { TargetsGrid, TargetsHistory, TargetsYear } from "../types";

export const targetsYearKeys = {
  /** Shares the "targets" root with the older report queries, so one invalidate refreshes both. */
  all: ["targets", "year"] as const,
  year: (year: number) => ["targets", "year", year] as const,
};

/** Everything the Targets pages show for one year, trimmed by the server to what the caller may see. */
export function useTargetsYear(year: number, options?: { enabled?: boolean }) {
  return useQuery<TargetsYear>({
    queryKey: targetsYearKeys.year(year),
    queryFn: () => targetsYearApi.getYear(year),
    enabled: options?.enabled ?? true,
    staleTime: 30 * 1000,
  });
}

export const targetsGridKeys = {
  grid: (year: number) => ["targets", "grid", year] as const,
  history: (limit: number) => ["targets", "history", limit] as const,
};

/** The Targets page grid for one year (people, shops and homeworkers with targets and actuals). */
export function useTargetsGrid(year: number | null) {
  return useQuery<TargetsGrid>({
    queryKey: targetsGridKeys.grid(year ?? 0),
    queryFn: () => targetsYearApi.getGrid(year ?? 0),
    enabled: year !== null,
    staleTime: 30 * 1000,
    retry: false,
  });
}

export const HISTORY_LIMIT = 6;

export function useTargetsHistory() {
  return useQuery<TargetsHistory>({
    queryKey: targetsGridKeys.history(HISTORY_LIMIT),
    queryFn: () => targetsYearApi.getHistory(HISTORY_LIMIT),
    staleTime: 30 * 1000,
    retry: false,
  });
}
