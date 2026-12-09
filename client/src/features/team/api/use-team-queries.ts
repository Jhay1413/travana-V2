import { useQuery } from "@tanstack/react-query";
import { teamApi } from "./team.api";
import type { MemberWorkload, TeamHistory, TeamOverview } from "../types";

export const HISTORY_LIMIT = 6;

export const teamKeys = {
  all: ["team"] as const,
  workload: (userId: string) => [...teamKeys.all, "workload", userId] as const,
  overview: () => [...teamKeys.all, "overview"] as const,
  history: (limit: number) => [...teamKeys.all, "history", limit] as const,
};

/** Open work a member holds, shown in the Remove dialog. Always fresh: it decides who must take over. */
export function useMemberWorkload(userId: string | null) {
  return useQuery<MemberWorkload>({
    queryKey: teamKeys.workload(userId ?? ""),
    queryFn: () => teamApi.getWorkload(userId as string),
    enabled: !!userId,
    staleTime: 0,
    gcTime: 0,
  });
}

/** Last activity, leave and shop cover for today. Branch managers get their own shop only. */
export function useTeamOverview(options?: { enabled?: boolean }) {
  return useQuery<TeamOverview>({
    queryKey: teamKeys.overview(),
    queryFn: teamApi.getOverview,
    enabled: options?.enabled ?? true,
    retry: false,
  });
}

/** The change log. Admins only: the server answers 403 to everyone else, so callers pass enabled=false. */
export function useTeamHistory(options?: { enabled?: boolean }) {
  return useQuery<TeamHistory>({
    queryKey: teamKeys.history(HISTORY_LIMIT),
    queryFn: () => teamApi.getHistory(HISTORY_LIMIT),
    enabled: options?.enabled ?? true,
    retry: false,
  });
}
