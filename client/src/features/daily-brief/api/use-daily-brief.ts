import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useToast } from "@/hooks/use-toast";
import { requestErrorMessage } from "@/lib/request-error";
import type { BriefDay, BriefScopeKey, BriefTickResult, DailyBrief } from "../types";
import { dailyBriefApi } from "./daily-brief.api";

export const dailyBriefKeys = {
  all: ["daily-brief"] as const,
  brief: (day: BriefDay, scope: BriefScopeKey) => [...dailyBriefKeys.all, "brief", day, scope] as const,
};

/** Today refetches every minute so the figures follow the team; yesterday is final and is read once. */
export function useDailyBrief(day: BriefDay, scope: BriefScopeKey) {
  return useQuery<DailyBrief>({
    queryKey: dailyBriefKeys.brief(day, scope),
    queryFn: () => dailyBriefApi.get(day, scope),
    placeholderData: keepPreviousData,
    refetchInterval: day === "today" ? 60_000 : false,
    retry: false,
  });
}

interface TickVars {
  pointKey: string;
  date: string;
  ticked: boolean;
}

/**
 * Ticks one talking point for the whole agency. The page shows the tick at once from its own pending state (so the
 * checkbox follows the click); this hook writes the answer into every cached brief and then reads the agency's list again,
 * which also brings in who else ticked since. `onDone` fires when the request has finished either way.
 */
export function useTickMeetingPoint(onDone: (pointKey: string) => void) {
  const queryClient = useQueryClient();
  const { toast } = useToast();
  return useMutation<BriefTickResult, unknown, TickVars>({
    mutationFn: ({ pointKey, date, ticked }) => dailyBriefApi.tick(pointKey, date, ticked),
    onSuccess: (result) => {
      queryClient.setQueriesData<DailyBrief>({ queryKey: dailyBriefKeys.all }, (brief) =>
        brief && brief.meeting.date === result.date
          ? {
              ...brief,
              meeting: {
                ...brief.meeting,
                points: brief.meeting.points.map((p) => (p.key === result.key ? { ...p, ticked: result.ticked, tickedByName: result.ticked ? p.tickedByName : null } : p)),
              },
            }
          : brief,
      );
    },
    onError: (err) => {
      toast({ title: "Couldn't save that tick", description: requestErrorMessage(err, "Please try again."), variant: "destructive" });
    },
    onSettled: (_result, _error, vars) => {
      onDone(vars.pointKey);
      void queryClient.invalidateQueries({ queryKey: dailyBriefKeys.all });
    },
  });
}
