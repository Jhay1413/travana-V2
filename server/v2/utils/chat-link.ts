import { portalConversationId } from "./portal-conversation-id";

/** Where staff read chat messages (internal chats and customer portal chats): the Chat page, opened on that conversation. */
export function chatConversationLink(conversationId: string): string {
  return `/chat?conversation=${encodeURIComponent(conversationId)}`;
}

/** Where Inbox users read a customer's portal chat: the Inbox, opened on the conversation "portal:<clientId>". */
export function portalInboxLink(clientId: string): string {
  return `/conversations?conversation=${encodeURIComponent(portalConversationId(clientId))}`;
}
