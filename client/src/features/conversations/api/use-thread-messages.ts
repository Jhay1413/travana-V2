import { useCallback } from "react";
import { flattenMessagePages } from "../lib/flatten-message-pages";
import { isPortalConversationId } from "../lib/portal-conversation-id";
import type { SsMessage } from "./messages.api";
import { usePortalMessages } from "./use-portal-conversations";
import { useMessages } from "./use-messages";

export interface ThreadMessages {
  /** Raw provider messages, undefined until the first page lands. Order is not guaranteed; the caller sorts. */
  items: SsMessage[] | undefined;
  isLoading: boolean;
  /** Older messages exist beyond what is loaded (portal threads only). */
  hasOlder: boolean;
  loadOlder: () => void;
  isLoadingOlder: boolean;
}

/**
 * The messages of the open conversation. The routing happens here, by id: a portal thread reads the portal endpoint
 * (newest page first, older pages on demand), everything else reads SendSeven exactly as before. The unused side's
 * query stays disabled, so a portal id is never requested from SendSeven.
 */
export function useThreadMessages(conversationId: string | null): ThreadMessages {
  const portal = isPortalConversationId(conversationId);
  const sendSeven = useMessages(portal ? null : conversationId);
  const portalThread = usePortalMessages(portal ? conversationId : null);
  const { fetchNextPage } = portalThread;
  const loadOlder = useCallback(() => void fetchNextPage(), [fetchNextPage]);

  if (portal) {
    return {
      items: portalThread.data ? flattenMessagePages(portalThread.data.pages) : undefined,
      isLoading: portalThread.isLoading,
      hasOlder: !!portalThread.hasNextPage,
      loadOlder,
      isLoadingOlder: portalThread.isFetchingNextPage,
    };
  }
  return {
    items: sendSeven.data?.items,
    isLoading: sendSeven.isLoading,
    hasOlder: false,
    loadOlder,
    isLoadingOlder: false,
  };
}
