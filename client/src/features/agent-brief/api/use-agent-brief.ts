import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useToast } from "@/hooks/use-toast";
import { requestErrorMessage } from "@/lib/request-error";
import { dailyBriefKeys } from "@/features/daily-brief";
import { taskApi, taskKeys } from "@/features/tasks";
import { ticketApi, ticketKeys } from "@/features/tickets";
import type { AgentBrief, AgentBriefNote, AgentBriefWorkItem, BriefDay } from "../types";
import { agentBriefApi } from "./agent-brief.api";

export const agentBriefKeys = {
  all: ["agent-brief"] as const,
  brief: (userId: string, day: BriefDay) => [...agentBriefKeys.all, "brief", userId, day] as const,
};

/** Today refetches every minute so the figures follow the person; yesterday is final and is read once. */
export function useAgentBrief(userId: string, day: BriefDay) {
  return useQuery<AgentBrief>({
    queryKey: agentBriefKeys.brief(userId, day),
    queryFn: () => agentBriefApi.get(userId, day),
    placeholderData: keepPreviousData,
    refetchInterval: day === "today" ? 60_000 : false,
    retry: false,
  });
}

/** Saves the running note and writes the answer into the cached brief. */
export function useSaveAgentNote(userId: string) {
  const queryClient = useQueryClient();
  const { toast } = useToast();
  return useMutation<AgentBriefNote, unknown, string>({
    mutationFn: (body) => agentBriefApi.saveNote(userId, body),
    onSuccess: (note) => {
      queryClient.setQueriesData<AgentBrief>({ queryKey: agentBriefKeys.all }, (brief) => (brief && brief.agent.id === userId ? { ...brief, note } : brief));
    },
    onError: (err) => {
      toast({ title: "Couldn't save the notes", description: requestErrorMessage(err, "Please try again."), variant: "destructive" });
    },
  });
}

export interface WorkVars {
  kind: "Task" | "Ticket";
  /** The item as listed; a ticket's own status is restored on undo. */
  item: AgentBriefWorkItem;
  /** true = tick it done, false = put it back. */
  done: boolean;
}

/**
 * Ticks a task or ticket done (or puts it back) with the endpoints the rest of the app already uses, then reads the
 * brief again so the counts and "N late" chips follow. A failed request calls `onRollback` so the page can undo
 * its optimistic tick.
 */
export function useCompleteWorkItem(onRollback: (vars: WorkVars) => void) {
  const queryClient = useQueryClient();
  const { toast } = useToast();
  return useMutation<unknown, unknown, WorkVars>({
    mutationFn: ({ kind, item, done }) =>
      kind === "Task" ? taskApi.update(item.id, { completed: done }) : ticketApi.update(item.id, { status: done ? "Closed" : (item.status ?? "Open") }),
    onError: (err, vars) => {
      onRollback(vars);
      toast({ title: "Couldn't update that item", description: requestErrorMessage(err, "Please try again."), variant: "destructive" });
    },
    onSettled: (_result, _error, vars) => {
      void queryClient.invalidateQueries({ queryKey: agentBriefKeys.all });
      void queryClient.invalidateQueries({ queryKey: dailyBriefKeys.all });
      void queryClient.invalidateQueries({ queryKey: vars.kind === "Task" ? taskKeys.all : ticketKeys.all });
    },
  });
}
