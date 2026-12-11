import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { ReplyChannel } from "@shared/messages/message-centre.contract";
import { quickRepliesApi } from "./quick-replies.api";

export const quickReplyKeys = {
  all: ["inbox-quick-replies"] as const,
  available: (channel: ReplyChannel) => ["inbox-quick-replies", "available", channel] as const,
};

/** Ready-made replies switched on for this channel. Only fetched while the popover is open. */
export function useAvailableQuickReplies(channel: ReplyChannel | null, enabled: boolean) {
  return useQuery({
    queryKey: quickReplyKeys.available(channel ?? "whatsapp"),
    queryFn: () => quickRepliesApi.available(channel as ReplyChannel),
    enabled: enabled && channel !== null,
    staleTime: 0,
  });
}

/** Fills a reply in for a conversation. The text goes into the reply box; it is never sent. */
export function useRenderQuickReply() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: { id: string; conversationId: string }) => quickRepliesApi.render(input.id, input.conversationId),
    // Rendering bumps the "used N times" counter on the Messages page.
    onSettled: () => qc.invalidateQueries({ queryKey: quickReplyKeys.all }),
  });
}
