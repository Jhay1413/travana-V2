import type { MessageQuickReply } from "@shared/schema";
import { DETAIL_LABELS, isMessageDetailKey } from "@shared/messages/details";
import type { MessageDetailKey, RenderedReply } from "@shared/messages/message-centre.contract";
import { AppError } from "../../utils/error-handler";
import { clientIdFromPortalConversationId, isPortalConversationId } from "../../utils/portal-conversation-id";
import type { Scope } from "../../utils/scope";
import { branchRepository } from "../branch/branch.repository";
import { contactLinkService } from "../contact-link/contact-link.service";
import { conversationsService } from "../conversations/conversations.service";
import { neonClientService } from "../neon-client/neon-client.service";
import { portalInboxService } from "../portal-inbox/portal-inbox.service";
import { buildContextForClient } from "../sms/sms.service";
import { userRepository } from "../user/user.repository";
import { quickRepliesRepository as repo } from "./quick-replies.repository";
import {
  REPLY_CHANNELS,
  type QuickReply,
  type QuickReplyActor,
  type QuickReplyInput,
  type QuickReplyWrite,
  type RenderTarget,
  type ReplyChannel,
} from "./quick-replies.types";
import { activityLogService } from "../activity-log/activity-log.service";

const NOT_FOUND = "Ready-made reply not found";
const NAMED = /\{\{\s*([a-z_]+)\s*\}\}/g;

function actorOf(scope: Pick<Scope, "orgId" | "userId">): QuickReplyActor {
  if (!scope.orgId) throw new AppError("No organisation in scope", 400);
  if (!scope.userId) throw new AppError("Authentication required", 401);
  return { orgId: scope.orgId, userId: scope.userId };
}

function toReply(row: MessageQuickReply, userId: string): QuickReply {
  return {
    id: row.id,
    title: row.title,
    body: row.body,
    channels: REPLY_CHANNELS.filter((c) => row.channels.includes(c)),
    visibility: row.visibility,
    useCount: row.useCount,
    isMine: row.ownerUserId === userId,
    updatedAt: (row.updatedAt ?? row.createdAt).toISOString(),
  };
}

function firstWord(value: string | null | undefined): string {
  return (value ?? "").trim().split(/\s+/)[0] ?? "";
}

/** Fills {{first_name}} etc. Anything without a value stays visible as {First name} and is reported once. */
export function fillReply(body: string, values: Partial<Record<MessageDetailKey, string>>): RenderedReply {
  const unresolved: MessageDetailKey[] = [];
  const text = body.replace(NAMED, (whole, name: string) => {
    if (!isMessageDetailKey(name)) return whole;
    const value = values[name]?.trim();
    if (value) return value;
    if (!unresolved.includes(name)) unresolved.push(name);
    return `{${DETAIL_LABELS[name]}}`;
  });
  return { text, unresolved };
}

type ClientLike = Awaited<ReturnType<typeof neonClientService.getNeonClientById>>;

/**
 * The client a render is about, using the scope rules the Inbox already applies:
 * - a clientId goes through neonClientService.getNeonClientById (out of scope = 404), as WhatsApp updates do;
 * - a "portal:<clientId>" conversation must be one of the org's portal chats (portalInboxService, other agency = 404);
 * - any other conversation is read from the org's own SendSeven workspace (conversationsService.getById), and its
 *   linked client comes from contactLinkService.getStatus, where a client the caller cannot see reads as unlinked.
 * Null means "no client known": the client details stay unresolved, the reply is still produced.
 */
async function resolveClient(scope: Scope, target: RenderTarget): Promise<ClientLike | null> {
  let linked: ClientLike | null = null;

  if (target.conversationId) {
    const id = target.conversationId;
    if (isPortalConversationId(id)) {
      const clientId = clientIdFromPortalConversationId(id);
      if (!clientId) throw new AppError("Conversation not found", 404);
      await portalInboxService.getConversation(scope.orgId, id);
      linked = await neonClientService.getNeonClientById(clientId, scope).catch(() => null);
    } else {
      const conversation = await conversationsService.getById(scope.orgId, id);
      if (conversation.contact_id) {
        const status = await contactLinkService.getStatus(conversation.contact_id, {}, scope).catch(() => null);
        linked = status?.linkedClient ?? null;
      }
    }
  }

  if (target.clientId) {
    return neonClientService.getNeonClientById(target.clientId, scope);
  }
  return linked;
}

export const quickRepliesService = {
  /** Management list: team replies plus the caller's own private ones. */
  async list(scope: Scope): Promise<{ items: QuickReply[] }> {
    const actor = actorOf(scope);
    const rows = await repo.listVisible(actor.orgId, actor.userId);
    return { items: rows.map((r) => toReply(r, actor.userId)) };
  },

  /** What the Inbox composer offers: same visibility, only replies switched on for this conversation's channel. */
  async available(scope: Scope, channel?: ReplyChannel): Promise<{ items: QuickReply[] }> {
    const actor = actorOf(scope);
    const rows = await repo.listVisible(actor.orgId, actor.userId, channel);
    return { items: rows.map((r) => toReply(r, actor.userId)) };
  },

  async create(scope: Scope, input: QuickReplyInput): Promise<QuickReply> {
    const actor = actorOf(scope);
    const write: QuickReplyWrite = { ...input, ownerUserId: actor.userId };
    const created = await repo.insert(actor.orgId, actor.userId, write);
    if (input.visibility !== "me") activityLogService.recordEntity(scope, "settings.template.change", { type: "quick-reply", id: created.id }, { summary: "Created a team quick reply" });
    return toReply(created, actor.userId);
  },

  async update(scope: Scope, id: string, input: QuickReplyInput): Promise<QuickReply> {
    const actor = actorOf(scope);
    const existing = await repo.findVisibleById(actor.orgId, actor.userId, id);
    if (!existing) throw new AppError(NOT_FOUND, 404);
    // A colleague's team reply must not be made private to someone else (it would vanish for its author and the team).
    if (input.visibility === "me" && existing.ownerUserId !== actor.userId) {
      throw new AppError("Only the person who wrote this reply can make it private", 403);
    }
    const write: QuickReplyWrite = { ...input, ownerUserId: existing.ownerUserId ?? actor.userId };
    const row = await repo.update(actor.orgId, actor.userId, id, write);
    if (!row) throw new AppError(NOT_FOUND, 404);
    if (input.visibility !== "me") activityLogService.recordEntity(scope, "settings.template.change", { type: "quick-reply", id }, { summary: "Edited a team quick reply" });
    return toReply(row, actor.userId);
  },

  async remove(scope: Scope, id: string): Promise<{ removed: true }> {
    const actor = actorOf(scope);
    if (!(await repo.delete(actor.orgId, actor.userId, id))) throw new AppError(NOT_FOUND, 404);
    activityLogService.recordEntity(scope, "settings.template.change", { type: "quick-reply", id }, { summary: "Deleted a quick reply" });
    return { removed: true };
  },

  /** Produces text only. Nothing is sent: the agent reads it in the composer and presses Send themselves. */
  async render(scope: Scope, id: string, target: RenderTarget): Promise<RenderedReply> {
    const actor = actorOf(scope);
    const reply = await repo.findVisibleById(actor.orgId, actor.userId, id);
    if (!reply) throw new AppError(NOT_FOUND, 404);

    const client = await resolveClient(scope, target);

    const values: Partial<Record<MessageDetailKey, string>> = {};
    if (client) {
      values.first_name = firstWord(client.firstName);
      const ctx = await buildContextForClient({
        id: client.id,
        orgId: client.orgId,
        email: client.email,
        firstName: client.firstName,
        surename: client.surename,
      });
      values.destination = ctx.destination ?? "";
      values.departure_date = ctx.departure_date ?? "";
    }
    const author = await userRepository.findRoleAndNameById(actor.userId).catch(() => undefined);
    values.agent_name = firstWord(author?.name);
    if (scope.branchId) {
      const branch = await branchRepository.findById(scope.branchId, actor.orgId).catch(() => null);
      values.shop_phone = branch?.phone ?? "";
    }

    const rendered = fillReply(reply.body, values);
    try {
      await repo.incrementUse(actor.orgId, id);
    } catch (err) {
      console.warn(`[quick-replies] use counter not updated for ${id}:`, err);
    }
    return rendered;
  },
};
