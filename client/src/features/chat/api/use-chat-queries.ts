import { useQuery } from "@tanstack/react-query";
import { chatApi } from "./chat.api";
import type { ChatConversation, ChatMessage } from "@/features/chat/types";
import { shouldRetryChatQuery } from "@/features/chat/lib/moved-portal-chat";

export const chatKeys = {
  all: ["chat"] as const,
  conversations: () => [...chatKeys.all, "conversations"] as const,
  messages: (conversationId: string) => [...chatKeys.all, "messages", conversationId] as const,
};

export function useChatConversations() {
  return useQuery<ChatConversation[]>({
    queryKey: chatKeys.conversations(),
    queryFn: chatApi.getConversations,
    refetchInterval: 2000,
  });
}

export function useChatMessages(conversationId: string) {
  return useQuery<ChatMessage[]>({
    queryKey: chatKeys.messages(conversationId),
    queryFn: () => chatApi.getMessages(conversationId),
    enabled: !!conversationId,
    refetchInterval: 3000,
    // A customer chat that moved to the Inbox answers 409 for good: no retries, the page redirects.
    retry: shouldRetryChatQuery,
  });
}
