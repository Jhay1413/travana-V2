import { AppError } from "../../utils/error-handler";
import { chatConversationLink, portalInboxLink } from "../../utils/chat-link";
import { plainTextToHtml } from "../../utils/escape-html";
import { clientIdFromPortalConversationId, portalConversationId } from "../../utils/portal-conversation-id";
import { realtimeService } from "../../realtime/realtime.service";
import { pushNotificationService } from "../notification/push-notification.service";
import { userOrgRolesRepository } from "../user-org-roles/user-org-roles.repository";
import { userRepository } from "../user/user.repository";
import { clientDisplayName, EMPTY_BADGE_COUNTS, toBadgeCountsDto, toConversationDto, toMessageDto } from "./portal-inbox.mapper";
import { portalInboxRepository as repo } from "./portal-inbox.repository";
import {
  DONE_SNOOZE_DAYS,
  type ConversationType,
  type PortalBadgeCountsDto,
  type PortalConversationDto,
  type PortalConversationListDto,
  type PortalConversationRow,
  type PortalInboxListParams,
  type PortalMessageDto,
  PORTAL_AUTOMATIC_SENDER,
  type PortalMessagesPageDto,
  type PortalStatePatch,
} from "./portal-inbox.types";

const NOT_FOUND = "Conversation not found";
const DAY_MS = 24 * 60 * 60 * 1000;
const AUTOMATIC_SENDER = PORTAL_AUTOMATIC_SENDER;

// Staff-side service for customer portal chats shown in the Inbox. Every method takes the caller's org and reads/writes
// only through the client's org (see the repository): another agency's "portal:<id>" is a 404, and a caller with no org
// (a platform admin outside an agency) gets nothing, never an unscoped answer.

function publish(orgId: string, type: "message.received" | "message.sent" | "conversation.updated", clientId: string): void {
  try {
    realtimeService.publish(orgId, { type, conversationId: portalConversationId(clientId) });
  } catch (err) {
    console.warn(`[portal-inbox] realtime publish failed for ${portalConversationId(clientId)}:`, err);
  }
}

async function loadOwned(orgId: string, conversationId: string): Promise<PortalConversationRow> {
  const clientId = clientIdFromPortalConversationId(conversationId);
  if (!orgId || !clientId) throw new AppError(NOT_FOUND, 404);
  const row = await repo.findOne(orgId, clientId);
  if (!row) throw new AppError(NOT_FOUND, 404);
  return row;
}

async function present(row: PortalConversationRow): Promise<PortalConversationDto> {
  const last = (await repo.findLastMessages([row.clientId])).get(row.clientId);
  return toConversationDto(row, last, new Date());
}

/** Applies a state change to an owned conversation, tells the org's other Inbox users, returns the fresh conversation. */
async function change(
  orgId: string,
  conversationId: string,
  patch: PortalStatePatch,
  preloaded?: PortalConversationRow,
): Promise<PortalConversationDto> {
  const row = preloaded ?? (await loadOwned(orgId, conversationId));
  // A conversation with no state row reads as Done/Open by its last message: the row this write may create must start
  // with the status the staff member saw, never silently flip it.
  await repo.applyState(orgId, row.clientId, { statusIfNew: row.status ?? "open", ...patch });
  publish(orgId, "conversation.updated", row.clientId);
  return portalInboxService.getConversation(orgId, conversationId);
}

/** Users who cannot open the Inbox (its routes deny homeworkers and referral agents): never linked to it, never assignees. */
async function inboxBlockedUserIds(orgId: string): Promise<Set<string>> {
  const [homeworkers, referralAgents] = await Promise.all([
    userOrgRolesRepository.findHomeworkerUserIds({ orgId }),
    userOrgRolesRepository.findReferralAgentUserIds({ orgId }),
  ]);
  return new Set([...homeworkers, ...referralAgents]);
}

export const portalInboxService = {
  async listConversations(orgId: string, userId: string | null, params: PortalInboxListParams): Promise<PortalConversationListDto> {
    const empty = !orgId;
    const { rows, total } = empty ? { rows: [], total: 0 } : await repo.list(orgId, params, userId, new Date());
    const lastMessages = await repo.findLastMessages(rows.map((r) => r.clientId));
    const now = new Date();
    const totalPages = Math.max(1, Math.ceil(total / params.pageSize));
    return {
      items: rows.map((r) => toConversationDto(r, lastMessages.get(r.clientId), now)),
      pagination: {
        total,
        page: params.page,
        page_size: params.pageSize,
        total_pages: totalPages,
        has_next: params.page < totalPages,
        has_prev: params.page > 1,
        next_cursor: null,
        prev_cursor: null,
      },
    };
  },

  async getConversation(orgId: string, conversationId: string): Promise<PortalConversationDto> {
    return present(await loadOwned(orgId, conversationId));
  },

  async listMessages(orgId: string, conversationId: string, limit: number, before?: string): Promise<PortalMessagesPageDto> {
    const row = await loadOwned(orgId, conversationId);
    const page = await repo.listMessages(row.clientId, limit, before);
    const name = clientDisplayName(row);
    return {
      items: page.rows.map((m) => toMessageDto(m, row.clientId, name)),
      pagination: {
        page_size: limit,
        has_more: page.hasMore,
        next_cursor: page.hasMore && page.rows.length > 0 ? page.rows[page.rows.length - 1].id : null,
      },
    };
  },

  /**
   * A staff reply typed in the Inbox. ONE portal_messages row (what the customer reads), the customer's web push, a
   * copy in the Live Chat thread when there is one (chat_messages only, so Live Chat shows it without a second portal
   * row), the state (last agent message, read; an unassigned conversation becomes the replier's, as in the Inbox)
   * and a realtime event. A Done or snoozed conversation stays as it is.
   */
  async reply(orgId: string, userId: string | null, conversationId: string, text: string): Promise<PortalMessageDto> {
    const row = await loadOwned(orgId, conversationId);
    const body = text.trim();
    if (!body) throw new AppError("Message text required", 400);
    if (!userId) throw new AppError("Authentication required", 401);
    const author = await userRepository.findRoleAndNameById(userId);
    const agentName = author?.name?.trim() || "Your Travel Agent";

    const saved = await repo.insertAgentMessage(row.clientId, userId, agentName, body);

    try {
      await pushNotificationService.sendToClient(row.clientId, {
        title: `Message from ${agentName || "Your Travel Agent"}`,
        body: body.length > 120 ? body.slice(0, 117) + "..." : body,
        url: "/portal/messages",
      });
    } catch (err) {
      console.error("[portal-inbox] customer push failed (message was saved):", err);
    }

    try {
      const liveChatId = await repo.findLiveChatConversationId(row.clientId);
      if (liveChatId) await repo.insertLiveChatMessage(liveChatId, userId, plainTextToHtml(body));
    } catch (err) {
      console.error("[portal-inbox] copy into Live Chat failed (message was saved):", err);
    }

    // The customer already has the message, so a failure here is logged, not reported as a failed send (a retry would duplicate it).
    try {
      await repo.applyState(orgId, row.clientId, {
        staffLastReadAt: "now",
        // Decided in the write itself, so a concurrent assignment is never overwritten.
        assignedUserIdIfUnassigned: userId,
        statusIfNew: row.status ?? "open",
      });
      publish(orgId, "message.sent", row.clientId);
    } catch (err) {
      console.error("[portal-inbox] reply saved but the conversation state was not updated:", err);
    }
    return toMessageDto(saved, row.clientId, clientDisplayName(row));
  },

  /**
   * An automatic reply (the out-of-hours message): the same portal_messages row and customer push as a staff reply, but
   * written by no user, so there is no assignee, no Live Chat copy and no read/answered change: the conversation stays
   * open and unread for staff, who still owe the customer an answer. Throws when the row cannot be saved.
   */
  async replyAutomatic(orgId: string, clientId: string, text: string): Promise<void> {
    const body = text.trim();
    if (!orgId || !body) throw new AppError("Message text required", 400);
    const row = await repo.findOne(orgId, clientId);
    if (!row) throw new AppError(NOT_FOUND, 404);
    await repo.insertAgentMessage(clientId, null, AUTOMATIC_SENDER, body);
    try {
      await pushNotificationService.sendToClient(clientId, {
        title: `Message from ${AUTOMATIC_SENDER}`,
        body: body.length > 120 ? body.slice(0, 117) + "..." : body,
        url: "/portal/messages",
      });
    } catch (err) {
      console.error("[portal-inbox] customer push failed (automatic reply was saved):", err);
    }
    publish(orgId, "message.sent", clientId);
  },

  markRead(orgId: string, conversationId: string): Promise<PortalConversationDto> {
    return change(orgId, conversationId, { staffLastReadAt: "now" });
  },

  /** Back to unread: read up to just before the customer's newest message. Nothing to do when they never wrote. */
  async markUnread(orgId: string, conversationId: string): Promise<PortalConversationDto> {
    const row = await loadOwned(orgId, conversationId);
    if (!row.lastCustomerAt) return present(row);
    return change(orgId, conversationId, { staffLastReadAt: new Date(row.lastCustomerAt.getTime() - 1) }, row);
  },

  /** Assignee must be an active member of the SAME org who can open the Inbox (not a homeworker or referral agent). */
  async assign(orgId: string, conversationId: string, assigneeId: string): Promise<PortalConversationDto> {
    const row = await loadOwned(orgId, conversationId);
    const member = await repo.findActiveOrgMember(orgId, assigneeId);
    if (!member) throw new AppError(`User ${assigneeId} not found`, 404);
    if ((await inboxBlockedUserIds(orgId)).has(member.id)) {
      throw new AppError("That person cannot open the Inbox, so a conversation cannot be assigned to them", 400);
    }
    return change(orgId, conversationId, { assignedUserId: member.id }, row);
  },

  unassign(orgId: string, conversationId: string): Promise<PortalConversationDto> {
    return change(orgId, conversationId, { assignedUserId: null });
  },

  /** Hides it until `until`. Like the Inbox, a snooze 300+ days away means Done. */
  async snooze(orgId: string, conversationId: string, until: Date): Promise<PortalConversationDto> {
    const now = Date.now();
    if (until.getTime() <= now) throw new AppError("snoozed_until must be in the future", 400);
    if (until.getTime() - now >= DONE_SNOOZE_DAYS * DAY_MS) return portalInboxService.done(orgId, conversationId);
    return change(orgId, conversationId, { status: "open", snoozedUntil: until });
  },

  unsnooze(orgId: string, conversationId: string): Promise<PortalConversationDto> {
    return change(orgId, conversationId, { snoozedUntil: null });
  },

  done(orgId: string, conversationId: string): Promise<PortalConversationDto> {
    return change(orgId, conversationId, { status: "done", snoozedUntil: null });
  },

  reopen(orgId: string, conversationId: string): Promise<PortalConversationDto> {
    return change(orgId, conversationId, { status: "open", snoozedUntil: null });
  },

  setType(orgId: string, conversationId: string, type: ConversationType | null): Promise<PortalConversationDto> {
    return change(orgId, conversationId, { conversationType: type });
  },

  async badgeCounts(orgId: string, userId: string | null): Promise<PortalBadgeCountsDto> {
    if (!orgId) return EMPTY_BADGE_COUNTS;
    return toBadgeCountsDto(await repo.badgeCounts(orgId, userId, new Date()));
  },

  // ── Called by the customer-facing and Live Chat code paths ─────────────────────────────────────────────────────

  /**
   * The customer just sent a message (already saved). Stamps the state (a Done or snoozed conversation reopens, as a
   * WhatsApp one does) and tells the org's Inbox. Throws on failure: the caller must log it and carry on, never lose
   * or block the customer's message because of this step.
   */
  async recordCustomerMessage(clientId: string): Promise<void> {
    const orgId = await repo.findClientOrgId(clientId);
    if (!orgId) throw new Error(`Client ${clientId} has no agency: portal message not shown in the Inbox`);
    await repo.applyState(orgId, clientId, { status: "open", snoozedUntil: null });
    publish(orgId, "message.received", clientId);
  },

  /**
   * A staff member replied on Live Chat AND the bridge wrote the customer's portal_messages row (the caller calls this
   * only then). Marks the portal conversation read and tells the Inbox, which re-derives "answered" from the messages.
   * A row created here starts with the status the conversation now reads as (answered, so Done unless a row said otherwise).
   */
  async recordLiveChatReply(chatConversationId: string): Promise<void> {
    const link = await repo.findPortalClientForLiveChat(chatConversationId);
    if (!link) return;
    const row = await repo.findOne(link.orgId, link.clientId);
    await repo.applyState(link.orgId, link.clientId, { staffLastReadAt: "now", statusIfNew: row?.status ?? "open" });
    publish(link.orgId, "message.sent", link.clientId);
  },

  /**
   * Where each recipient of a "customer wrote" notification should land: Inbox users open the portal conversation in
   * the Inbox; users who cannot open the Inbox (homeworkers, referral agents) keep the Live Chat link. If the roles
   * cannot be read, everyone gets the Live Chat link, which every recipient can open.
   */
  async notificationLinks(orgId: string | null, clientId: string, chatConversationId: string, recipientIds: string[]): Promise<Map<string, string>> {
    const chatLink = chatConversationLink(chatConversationId);
    const links = new Map<string, string>(recipientIds.map((id) => [id, chatLink]));
    if (!orgId) return links;
    try {
      const blocked = await inboxBlockedUserIds(orgId);
      const inboxLink = portalInboxLink(clientId);
      for (const id of recipientIds) if (!blocked.has(id)) links.set(id, inboxLink);
    } catch (err) {
      console.error("[portal-inbox] could not read recipient roles; using Live Chat links:", err);
    }
    return links;
  },
};
