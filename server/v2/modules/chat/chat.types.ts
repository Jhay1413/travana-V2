/** The signed-in staff member as Live Chat sees them: who, which agency, and their FULL role union. */
export interface ChatViewer {
  userId: string;
  /** "" for a platform admin outside an agency. */
  orgId: string;
  roles: readonly string[];
}

/**
 * Error code (HTTP 409) answered when a Live Chat by-id call targets a customer portal chat that the caller answers in
 * the Inbox instead. The body carries `inboxConversationId` ("portal:<clientId>") so the client can redirect.
 */
export const PORTAL_CHAT_MOVED_CODE = "PORTAL_CHAT_MOVED_TO_INBOX";
