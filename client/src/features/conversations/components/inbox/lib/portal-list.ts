import type { SsConversation, SsConversationList, SsPaginationMeta } from "../../../api/conversations.api";
import type { ListPortalConversationsQuery } from "../../../api/portal-conversations.api";
import { conversationActivityAt } from "../../../map";
import type { Conversation } from "../../../types";
import type { InboxFilters, QuickChip } from "./filters";
import { rowStatus } from "./row-status";

// Pure rules for showing portal conversations in the Inbox list next to the SendSeven ones. No React, no I/O.

export interface PortalListScope {
  tab: "open" | "snoozed" | "done";
  /** The custom SendSeven inbox (saved view) in force, or null for All Messages. */
  inboxId: string | null;
  filters: InboxFilters;
  chip: QuickChip;
  /** The server-side assignee filter the SendSeven list uses ('me' | 'unassigned'). */
  assignedTo?: string;
  search?: string;
  page: number;
  pageSize: number;
}

/**
 * The query for the portal list that matches the Inbox's current scope, or null when the scope can hold no portal
 * rows at all (so no request is made): a custom SendSeven inbox, a tag filter (portal chats have no tags), or a
 * channel filter that leaves Portal out.
 *
 * `unread` is deliberately not sent: the SendSeven list is not filtered by unread on the server either (the Unread
 * chip filters the loaded rows), and a server filter would drop the open row the moment opening it marks it read.
 */
export function portalListQuery(scope: PortalListScope): ListPortalConversationsQuery | null {
  if (scope.inboxId) return null;
  if (scope.filters.tags.length > 0) return null;
  if (scope.filters.channels.length > 0 && !scope.filters.channels.includes("portal")) return null;
  // The Needs reply chip cannot be asked of the server for portal chats, so it scans the newest portal chats of the
  // tab in one go (the largest page) and filters them here; see portalPageForChip.
  const scanning = scope.chip === "needs_reply";
  return {
    page: scanning ? 1 : scope.page,
    pageSize: scanning ? PORTAL_SCAN_PAGE_SIZE : scope.pageSize,
    status: scope.tab === "done" ? "closed" : scope.tab,
    assignedTo: scope.assignedTo,
    search: scope.search,
  };
}

/**
 * The "Needs reply" chip is a server filter for SendSeven (`needs_reply=true`); the portal list has no such
 * parameter, so apply it to the loaded page. Every other chip needs nothing here.
 */
export function filterPortalForChip<T extends Pick<SsConversation, "needs_reply">>(items: readonly T[], chip: QuickChip): T[] {
  return chip === "needs_reply" ? items.filter((i) => !!i.needs_reply) : [...items];
}

/** The server's largest page: how many of a tab's newest portal chats the Needs reply chip scans. */
export const PORTAL_SCAN_PAGE_SIZE = 100;

interface PortalPage {
  items: SsConversation[];
  pagination: SsPaginationMeta;
}

/**
 * The portal part of the merged list for the current chip and page.
 * - Any chip but Needs reply: the portal page as it came.
 * - Needs reply: the portal list was fetched as one big page and filtered here, so its rows show on page 1 only and it
 *   adds NOTHING to the pager (no Next that leads nowhere): its pagination is one page holding exactly the rows shown,
 *   and total is the filtered count, not the unfiltered one.
 */
export function portalPageForChip(portal: PortalPage | undefined, chip: QuickChip, page: number): PortalPage | undefined {
  if (!portal) return undefined;
  if (chip !== "needs_reply") return portal;
  const items = page === 1 ? filterPortalForChip(portal.items, chip) : [];
  return {
    items,
    pagination: { ...portal.pagination, total: items.length, page: 1, total_pages: 1, has_next: false, has_prev: false },
  };
}

/**
 * The Needs reply chip's count: SendSeven rows that need a reply on the loaded page, plus the portal's own
 * total_unanswered (not limited to the portal rows that happen to be loaded).
 */
export function needsReplyChipCount(sendSevenRows: readonly Conversation[], portalUnanswered: number | undefined, now: Date): number {
  const loaded = sendSevenRows.filter((c) => {
    const kind = rowStatus(c, now).kind;
    return kind === "needs_reply" || kind === "overdue";
  }).length;
  return loaded + (portalUnanswered ?? 0);
}

function activityMs(item: SsConversation): number {
  const t = Date.parse(conversationActivityAt(item));
  return Number.isNaN(t) ? 0 : t;
}

/**
 * One list out of the SendSeven page and the portal page for the same page number: each id once (SendSeven wins a
 * clash, which cannot happen for real ids), newest activity first. Either side may be missing, and the other still
 * lists. Pagination follows whichever source has more pages, so Next stays available while either has more.
 *
 * Limitation (by design, like the Done tab's two lists): both sources are paged on their own, so page N holds each
 * source's page N. A portal chat that is newer than everything on SendSeven page 2 but sits on portal page 3 shows
 * on page 3, not before page 2's rows.
 */
export function mergeConversationLists(
  sendSeven: SsConversationList | undefined,
  portal: { items: SsConversation[]; pagination: SsPaginationMeta } | undefined,
): SsConversationList | undefined {
  if (!sendSeven && !portal) return undefined;
  const seen = new Set<string>();
  const items: SsConversation[] = [];
  for (const item of [...(sendSeven?.items ?? []), ...(portal?.items ?? [])]) {
    if (seen.has(item.id)) continue;
    seen.add(item.id);
    items.push(item);
  }
  items.sort((a, b) => activityMs(b) - activityMs(a));

  const a = sendSeven?.pagination;
  const b = portal?.pagination;
  const base = a ?? (b as SsPaginationMeta);
  return {
    items,
    pagination: {
      ...base,
      total: (a?.total ?? 0) + (b?.total ?? 0),
      page_size: Math.max(a?.page_size ?? 0, b?.page_size ?? 0),
      total_pages: Math.max(a?.total_pages ?? 1, b?.total_pages ?? 1),
      has_next: !!a?.has_next || !!b?.has_next,
      has_prev: !!a?.has_prev || !!b?.has_prev,
    },
  };
}
