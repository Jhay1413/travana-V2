import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { toActivityParams, type ActivityFilters } from "../lib/activity-log-query";
import { activityLogApi } from "./activity-log.api";

export const activityLogKeys = {
  all: ["activity-log"] as const,
  list: (params: Record<string, string | number>) => [...activityLogKeys.all, "list", params] as const,
  options: (orgId: string) => [...activityLogKeys.all, "options", orgId] as const,
};

const STALE_MS = 15_000;

/** One page of the log. The previous page stays on screen while the next one loads. */
export function useActivityLog(filters: ActivityFilters) {
  const params = toActivityParams(filters);
  return useQuery({
    queryKey: activityLogKeys.list(params),
    queryFn: () => activityLogApi.list(params),
    placeholderData: keepPreviousData,
    staleTime: STALE_MS,
    retry: false,
  });
}

/** The people who appear in the log, for the person filter. */
export function useActivityLogOptions(orgId: string) {
  return useQuery({
    queryKey: activityLogKeys.options(orgId),
    queryFn: () => activityLogApi.options(orgId),
    staleTime: 60_000,
    retry: false,
  });
}
