// A customer's portal chat is one conversation in the Inbox with the id "portal:<clientId>". The prefix keeps it
// apart from SendSeven's opaque ids: anything that starts with it is OURS and must never reach a SendSeven-backed
// endpoint (/api/v2/conversations, /api/v2/messages). This file is the single place that knows the prefix.

export const PORTAL_CONVERSATION_PREFIX = "portal:";

const UUID_SHAPE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function portalConversationId(clientId: string): string {
  return `${PORTAL_CONVERSATION_PREFIX}${clientId}`;
}

export function isPortalConversationId(id: string | null | undefined): boolean {
  return typeof id === "string" && id.startsWith(PORTAL_CONVERSATION_PREFIX);
}

/** The client id inside a well-formed "portal:<uuid>" id, or null for anything else. */
export function clientIdFromPortalConversationId(id: string | null | undefined): string | null {
  if (!isPortalConversationId(id)) return null;
  const clientId = (id as string).slice(PORTAL_CONVERSATION_PREFIX.length);
  return UUID_SHAPE.test(clientId) ? clientId.toLowerCase() : null;
}

/**
 * True when a request URL sends a portal id to one of the SendSeven-backed endpoints. Used by the axios request
 * guard as a last line of defence: the Inbox routes by id before it ever builds such a URL, so this firing means a
 * call site skipped the routing seam.
 */
export function targetsSendSevenWithPortalId(url: string | null | undefined): boolean {
  if (!url) return false;
  const path = url.split("?")[0] ?? "";
  if (!/\/api\/v2\/(conversations|messages)(\/|$)/.test(path)) return false;
  const decoded = (() => {
    try {
      return decodeURIComponent(path);
    } catch {
      return path;
    }
  })();
  return decoded.includes(`/${PORTAL_CONVERSATION_PREFIX}`);
}

/** True for a UUID-shaped string (what a real deal id is). */
export function isUuid(value: string | null | undefined): boolean {
  return typeof value === "string" && UUID_SHAPE.test(value);
}

function holdsPortalId(value: unknown): boolean {
  if (typeof value === "string") return isPortalConversationId(value);
  if (Array.isArray(value)) return value.some((v) => typeof v === "string" && isPortalConversationId(v));
  return false;
}

/** Any field named for a conversation (conversation_id, conversation_ids, target_conversation_id, conversationId, ...) holding a portal id, singly or in a list. */
function carriesPortalId(value: unknown): boolean {
  if (typeof value !== "object" || value === null) return false;
  return Object.entries(value as Record<string, unknown>).some(([k, v]) => /conversation/i.test(k) && holdsPortalId(v));
}

/** The request-shaped form of the check: the URL path, or a `conversation_id` in the params or JSON body of a SendSeven-backed call. */
export function sendsPortalIdToSendSeven(req: { url?: string | null; params?: unknown; data?: unknown }): boolean {
  if (targetsSendSevenWithPortalId(req.url)) return true;
  const path = (req.url ?? "").split("?")[0] ?? "";
  if (!/\/api\/v2\/(conversations|messages)(\/|$)/.test(path)) return false;
  return carriesPortalId(req.params) || carriesPortalId(req.data);
}
