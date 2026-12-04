import { createKeyedSerialQueue } from "../lib/keyed-serial-queue";
import { isPortalConversationId } from "../lib/portal-conversation-id";
import {
  conversationsApi,
  type CloseConversationRequest,
  type ConversationUpdate,
  type SnoozeConversationRequest,
  type SsConversation,
} from "./conversations.api";
import { messagesApi, type MessageCreate, type SsMessage } from "./messages.api";
import { portalConversationsApi } from "./portal-conversations.api";

// THE ROUTING SEAM. Every Inbox read or action that takes a conversation id goes through here, and this file is the
// only place that decides between the SendSeven-backed endpoints (/api/v2/conversations, /api/v2/messages) and the
// portal ones (/api/v2/portal-conversations) by looking at the id. A portal id ("portal:<clientId>") must never reach
// a SendSeven endpoint, which answers 400 for it; the axios request guard in api/client/interceptors.ts backs this up.
//
// Calls that have no portal equivalent (merge, switch channel, summaries, AI state, templates, attachments, notes, tags)
// are not here on purpose: the UI hides those controls for a portal conversation.

// Read and unread for one portal conversation go out strictly in the order the user did them: opening a row sends
// "read", and a quick "Mark as unread" must not be overtaken by that request landing last.
const readStateQueue = createKeyedSerialQueue();

const portalUpdateError =() => new Error("That change is not available for portal conversations.");

/**
 * The generic PATCH, translated for a portal conversation: assignee, type and "mark read" have portal endpoints;
 * anything else (status, subject, notes) does not and is refused rather than silently dropped.
 */
async function updatePortal(id: string, body: ConversationUpdate): Promise<SsConversation> {
  let result: SsConversation | null = null;
  if ("assigned_user_id" in body) {
    result = body.assigned_user_id ? await portalConversationsApi.assign(id, body.assigned_user_id) : await portalConversationsApi.unassign(id);
  }
  if ("conversation_type" in body) result = await portalConversationsApi.setType(id, body.conversation_type ?? null);
  if (body.needs_reply === false) result = await readStateQueue.run(id, () => portalConversationsApi.markRead(id));
  if (!result) throw portalUpdateError();
  return result;
}

async function sendPortal(body: MessageCreate): Promise<SsMessage> {
  if ((body.attachments?.length ?? 0) > 0) throw new Error("Attachments are not available for portal conversations.");
  return portalConversationsApi.send(body.conversation_id as string, body.text ?? "");
}

export const inboxConversationsApi = {
  getById: (id: string): Promise<SsConversation> =>
    isPortalConversationId(id) ? portalConversationsApi.getById(id) : conversationsApi.getById(id),

  update: (id: string, body: ConversationUpdate): Promise<SsConversation> =>
    isPortalConversationId(id) ? updatePortal(id, body) : conversationsApi.update(id, body),

  assign: (id: string, userId: string): Promise<SsConversation> =>
    isPortalConversationId(id) ? portalConversationsApi.assign(id, userId) : conversationsApi.assign(id, userId),

  snooze: (id: string, body: SnoozeConversationRequest): Promise<SsConversation> =>
    isPortalConversationId(id) ? portalConversationsApi.snooze(id, body.snoozed_until) : conversationsApi.snooze(id, body),

  unsnooze: (id: string): Promise<SsConversation> =>
    isPortalConversationId(id) ? portalConversationsApi.unsnooze(id) : conversationsApi.unsnooze(id),

  close: (id: string, body: CloseConversationRequest = {}): Promise<SsConversation> =>
    isPortalConversationId(id) ? portalConversationsApi.close(id) : conversationsApi.close(id, body),

  reopen: (id: string): Promise<SsConversation> =>
    isPortalConversationId(id) ? portalConversationsApi.reopen(id) : conversationsApi.reopen(id),

  /** Best-effort "this was read" when a conversation is opened. SendSeven's version is a no-op on their side (see useMarkConversationRead). */
  markRead: async (id: string): Promise<void> => {
    if (isPortalConversationId(id)) await readStateQueue.run(id, () => portalConversationsApi.markRead(id));
    else await conversationsApi.update(id, { needs_reply: false });
  },

  /** "Mark as unread" is local-only for SendSeven conversations (no endpoint); portal conversations persist it. */
  markUnread: async (id: string): Promise<void> => {
    if (isPortalConversationId(id)) await readStateQueue.run(id, () => portalConversationsApi.markUnread(id));
  },

  /** A text reply. The id travels in the body for SendSeven (`conversation_id`) and in the path for portal. */
  sendMessage: (body: MessageCreate): Promise<SsMessage> =>
    isPortalConversationId(body.conversation_id) ? sendPortal(body) : messagesApi.send(body),

  /** Presence ping while composing. Portal customers have no typing indicator, so it is a no-op for them. */
  typing: async (id: string, stopped = false): Promise<void> => {
    if (isPortalConversationId(id)) return;
    await conversationsApi.typing(id, stopped);
  },
};
