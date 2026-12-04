import { mergeBadgeCounts } from "../lib/merge-badge-counts";
import { useConversationBadgeCounts } from "./use-conversations-queries";
import { usePortalBadgeCounts } from "./use-portal-conversations";

/**
 * The Inbox's counts: SendSeven's plus the portal's (see mergeBadgeCounts). Shared by the Inbox header/tabs and the
 * sidebar badge so the two can never disagree. Undefined until BOTH sources have answered (a failed one counts as
 * answered, with nothing to add), so the number never flashes low while one request is still in flight.
 */
export function useInboxBadgeCounts(options?: { enabled?: boolean }) {
  const sendSeven = useConversationBadgeCounts(undefined, options);
  const portal = usePortalBadgeCounts(options);
  const settled = (q: { isSuccess: boolean; isError: boolean }) => q.isSuccess || q.isError;
  const ready = (options?.enabled ?? true) && settled(sendSeven) && settled(portal);
  // `portalData` is the portal's own counts, for the few chips that need to count the two sources differently.
  return { data: ready ? mergeBadgeCounts(sendSeven.data, portal.data) : undefined, portalData: portal.data };
}
