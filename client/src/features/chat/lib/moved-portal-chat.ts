import { buildConversationInboxHref, clientIdFromPortalConversationId } from "@/features/conversations";

// A customer's portal chat is answered in the Inbox. For anyone who can open the Inbox, the server refuses a by-id Live
// Chat call on one with HTTP 409 + this code, carrying the Inbox conversation id ("portal:<clientId>") in the body. This
// file turns that answer into the Inbox link, so old notifications and bookmarks (/chat?conversation=<id>) still land
// in the right place. Homeworkers and referral agents never get this answer: Live Chat still serves them the chat.

export const PORTAL_CHAT_MOVED_CODE = "PORTAL_CHAT_MOVED_TO_INBOX";

interface MovedChatError {
  status?: unknown;
  code?: unknown;
  data?: { inboxConversationId?: unknown } | null;
}

/** The Inbox link a "moved to the Inbox" answer points at, or null for any other error (or a malformed target). */
export function inboxHrefForMovedChat(error: unknown): string | null {
  if (typeof error !== "object" || error === null) return null;
  const e = error as MovedChatError;
  if (e.status !== 409 || e.code !== PORTAL_CHAT_MOVED_CODE) return null;
  const id = e.data?.inboxConversationId;
  if (typeof id !== "string" || clientIdFromPortalConversationId(id) === null) return null;
  return buildConversationInboxHref(id);
}

/** React Query retry rule for Live Chat reads: a moved chat will never succeed, so it is not retried (the page redirects). */
export function shouldRetryChatQuery(failureCount: number, error: unknown): boolean {
  return inboxHrefForMovedChat(error) === null && failureCount < 3;
}
