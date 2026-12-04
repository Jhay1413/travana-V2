/**
 * A customer's portal chat is one conversation in the staff Inbox, identified by "portal:<clientId>". The prefix keeps
 * it apart from SendSeven's opaque conversation ids: anything that starts with it is OURS and must never be sent to
 * SendSeven.
 */
export const PORTAL_CONVERSATION_PREFIX = "portal:";

const UUID_SHAPE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function portalConversationId(clientId: string): string {
  return `${PORTAL_CONVERSATION_PREFIX}${clientId}`;
}

export function isPortalConversationId(value: string): boolean {
  return value.startsWith(PORTAL_CONVERSATION_PREFIX);
}

/** The client id inside a well-formed "portal:<uuid>" id, or null for anything else. */
export function clientIdFromPortalConversationId(value: string): string | null {
  if (!isPortalConversationId(value)) return null;
  const clientId = value.slice(PORTAL_CONVERSATION_PREFIX.length);
  return UUID_SHAPE.test(clientId) ? clientId.toLowerCase() : null;
}
