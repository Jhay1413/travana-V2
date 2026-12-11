import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { QuickReplyInput } from "../types";
import { quickRepliesApi } from "./quick-replies.api";
import { messageCentreKeys } from "./use-overview";

export const quickReplyKeys = {
  all: [...messageCentreKeys.all, "quick-replies"] as const,
  list: () => [...messageCentreKeys.all, "quick-replies", "list"] as const,
};

/** The ready-made updates this person can manage: the team's plus their own "Just me" ones. */
export function useQuickReplies() {
  return useQuery({
    queryKey: quickReplyKeys.list(),
    queryFn: () => quickRepliesApi.list(),
    staleTime: 30_000,
  });
}

export function useCreateQuickReply() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: QuickReplyInput) => quickRepliesApi.create(input),
    onSuccess: () => qc.invalidateQueries({ queryKey: quickReplyKeys.all }),
  });
}

export function useUpdateQuickReply() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: { id: string; values: QuickReplyInput }) => quickRepliesApi.update(input.id, input.values),
    onSuccess: () => qc.invalidateQueries({ queryKey: quickReplyKeys.all }),
  });
}

export function useDeleteQuickReply() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => quickRepliesApi.remove(id),
    onSuccess: () => qc.invalidateQueries({ queryKey: quickReplyKeys.all }),
  });
}
