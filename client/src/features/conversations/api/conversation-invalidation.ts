import type { QueryClient } from "@tanstack/react-query";
import { isPortalConversationId } from "../lib/portal-conversation-id";
import { conversationsKeys } from "./use-conversations-queries";
import { messagesKeys } from "./messages-keys";
import { portalConversationsKeys } from "./use-portal-conversations";

/** Which data sets a change touches. */
export interface InvalidationPlan {
  /** SendSeven lists, counts and details (`conversationsKeys.all`). */
  sendSeven: boolean;
  /** Portal list and counts (`portalConversationsKeys.all`). */
  portal: boolean;
  /** Per-conversation thread and detail to refresh. */
  threadIds: string[];
}

/**
 * What a change to these conversations should refresh. A `portal:` id refreshes only the portal list, counts and
 * thread; any other id only SendSeven's; both kinds together refresh both. No ids at all (a reconnect/resync, where
 * anything may have changed) refreshes both. Pure so the rule is unit-tested.
 */
export function invalidationPlanFor(conversationIds: readonly string[]): InvalidationPlan {
  if (conversationIds.length === 0) return { sendSeven: true, portal: true, threadIds: [] };
  const ids = [...new Set(conversationIds)];
  return {
    sendSeven: ids.some((id) => !isPortalConversationId(id)),
    portal: ids.some((id) => isPortalConversationId(id)),
    threadIds: ids,
  };
}

/** Applies a plan: thread + detail per id, then the list/count roots the plan names. */
export function applyInvalidationPlan(qc: QueryClient, plan: InvalidationPlan): void {
  for (const id of plan.threadIds) {
    void qc.invalidateQueries({ queryKey: messagesKeys.list(id) });
    void qc.invalidateQueries({ queryKey: conversationsKeys.detail(id) });
  }
  if (plan.sendSeven) void qc.invalidateQueries({ queryKey: conversationsKeys.all });
  if (plan.portal) void qc.invalidateQueries({ queryKey: portalConversationsKeys.all });
}

/** Refreshes what a mutation or event on these conversations changed; no ids = everything. */
export function invalidateConversationData(qc: QueryClient, conversationIds: readonly string[] = []): void {
  applyInvalidationPlan(qc, invalidationPlanFor(conversationIds));
}
