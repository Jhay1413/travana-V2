import { keepPreviousData, useInfiniteQuery, useQuery } from "@tanstack/react-query";
import { isPortalConversationId } from "../lib/portal-conversation-id";
import { portalConversationsApi, type ListPortalConversationsQuery } from "./portal-conversations.api";
import { messagesKeys } from "./messages-keys";

// Portal list and counts have their OWN root, apart from `conversationsKeys.all`, so a SendSeven event or mutation
// (which invalidates that root) never refetches them, and a portal event refreshes only them (see
// conversation-invalidation.ts). A portal thread sits under `messagesKeys.list(id)`, which is already per-id.
export const portalConversationsKeys = {
  all: ["portal-conversations"] as const,
  list: (query: ListPortalConversationsQuery) => [...portalConversationsKeys.all, "list", query] as const,
  badgeCounts: () => [...portalConversationsKeys.all, "badge-counts"] as const,
  messages: (conversationId: string) => [...messagesKeys.list(conversationId), "portal"] as const,
};

/** The portal list for the Inbox's current tab/filters. `query: null` switches it off (views with no portal rows). */
export function usePortalConversations(query: ListPortalConversationsQuery | null) {
  return useQuery({
    enabled: query !== null,
    queryKey: portalConversationsKeys.list(query ?? {}),
    queryFn: () => portalConversationsApi.list(query ?? {}),
    staleTime: 15_000,
    placeholderData: keepPreviousData,
  });
}

export function usePortalBadgeCounts(options?: { enabled?: boolean }) {
  return useQuery({
    queryKey: portalConversationsKeys.badgeCounts(),
    queryFn: () => portalConversationsApi.badgeCounts(),
    staleTime: 15_000,
    enabled: options?.enabled ?? true,
  });
}

/** One portal thread, newest page first; older pages load on demand through the `before` cursor. */
export function usePortalMessages(conversationId: string | null) {
  const id = conversationId && isPortalConversationId(conversationId) ? conversationId : null;
  return useInfiniteQuery({
    queryKey: portalConversationsKeys.messages(id ?? ""),
    queryFn: ({ pageParam }) => portalConversationsApi.messages(id as string, { before: pageParam }),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last) => (last.pagination.has_more ? (last.pagination.next_cursor ?? undefined) : undefined),
    enabled: !!id,
    staleTime: 10_000,
  });
}
