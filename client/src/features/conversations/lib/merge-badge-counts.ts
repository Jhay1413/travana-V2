import type { SsBadgeCounts } from "../api/conversations.api";

const sum = (a: number | undefined, b: number | undefined): number => (a ?? 0) + (b ?? 0);

/**
 * The Inbox's counts are SendSeven's plus the portal's. Either side may be missing (an agency with no SendSeven,
 * or a failed request), and the other one still counts. Both missing means "unknown", not zero.
 */
export function mergeBadgeCounts(sendSeven: SsBadgeCounts | undefined, portal: SsBadgeCounts | undefined): SsBadgeCounts | undefined {
  if (!sendSeven && !portal) return undefined;
  return {
    open_count: sum(sendSeven?.open_count, portal?.open_count),
    snoozed_count: sum(sendSeven?.snoozed_count, portal?.snoozed_count),
    unassigned_count: sum(sendSeven?.unassigned_count, portal?.unassigned_count),
    total_unanswered: sum(sendSeven?.total_unanswered, portal?.total_unanswered),
    unanswered_assigned_to_me: sum(sendSeven?.unanswered_assigned_to_me, portal?.unanswered_assigned_to_me),
    unread_count: sum(sendSeven?.unread_count, portal?.unread_count),
    unread_assigned_to_me: sum(sendSeven?.unread_assigned_to_me, portal?.unread_assigned_to_me),
    is_multi_agent: sendSeven?.is_multi_agent ?? portal?.is_multi_agent ?? false,
  };
}
