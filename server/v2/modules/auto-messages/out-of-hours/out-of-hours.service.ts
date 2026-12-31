import type { AutoMessageRule } from "@shared/schema";
import { realtimeService } from "../../../realtime/realtime.service";
import { runWithSendSevenConfigAsync } from "../../../utils/sendseven";
import { portalConversationId } from "../../../utils/portal-conversation-id";
import { conversationIntegrationRepository } from "../../conversation-integration/conversation-integration.repository";
import { conversationIntegrationService } from "../../conversation-integration/conversation-integration.service";
import { conversationsRepository } from "../../conversations/conversations.repository";
import { isHandledByHomeworker } from "../../customer-messaging/customer-messaging-whatsapp.service";
import { messagesRepository } from "../../messages/messages.repository";
import { organizationRepository } from "../../organization/organization.repository";
import { portalInboxService } from "../../portal-inbox/portal-inbox.service";
import { conversationStateRepository } from "../../sendseven-webhook/conversation-state.repository";
import { findExistingClientReadOnly } from "../../sendseven-webhook/identity.service";
import { sendsevenWebhookRepository } from "../../sendseven-webhook/sendseven-webhook.repository";
import type { SsWebhookEvent } from "../../sendseven-webhook/sendseven-webhook.types";
import { usageService } from "../../usage/usage.service";
import { autoMessagesRepository } from "../auto-messages.repository";
import { aiMayAnswer, answeredSince, isCustomerInbound, replyChannelOf } from "./out-of-hours.decision";
import { outOfHoursRepository } from "./out-of-hours.repository";
import { closedPeriodStart, hasOpeningHours, isOpenAt } from "./opening-hours";
import {
  OUT_OF_HOURS_MAX_BODY,
  OUT_OF_HOURS_META,
  OUT_OF_HOURS_PURPOSE,
  OUT_OF_HOURS_SUBJECT,
  type BranchScheduleRow,
  type ClientForOutOfHours,
  type OutOfHoursResult,
  type OutOfHoursSkip,
} from "./out-of-hours.types";

// The out-of-hours reply: when a customer messages while their shop is closed, send the agency's saved text ONCE per
// conversation per closed period. Nothing happens unless a manager switched the message on (an enabled rule with a
// body). The order is: cheap checks first, then every "should somebody else answer?" check, then the ledger row (the lock),
// and only then the send. A send that fails leaves the ledger row (no retry storm).

/** How many recent messages are read to see whether somebody already answered. */
const RECENT_MESSAGES = 50;

const skipped = (reason: OutOfHoursSkip): OutOfHoursResult => ({ status: "skipped", reason });

/** The saved reply text, only when the message is switched on and has a usable body. Throws on a database error. */
async function loadBody(orgId: string): Promise<string | null> {
  const rules: AutoMessageRule[] = await autoMessagesRepository.findRulesForPurpose(orgId, OUT_OF_HOURS_PURPOSE);
  // One rule per agency and type; if old duplicate rows disagree, any disabled row means off.
  if (rules.some((r) => !r.enabled)) return null;
  const rule = rules.find((r) => r.enabled && typeof r.smsBody === "string" && r.smsBody.trim().length > 0);
  const body = rule?.smsBody?.trim() ?? "";
  if (!body || body.length > OUT_OF_HOURS_MAX_BODY) return null;
  return body;
}

/** The linked client's branch, else the agency's default shop branch (or its only shop branch). */
async function resolveBranch(orgId: string, client: ClientForOutOfHours | null): Promise<BranchScheduleRow | null> {
  if (client?.branchId) return outOfHoursRepository.findBranch(orgId, client.branchId);
  const shops = await outOfHoursRepository.listShopBranches(orgId);
  return shops.find((b) => b.isDefault) ?? (shops.length === 1 ? shops[0] ?? null : null);
}

type Prepared = { periodStart: Date; periodKey: string };

/** The checks every channel shares: not homeworker-handled, the shop is closed now, and this period was not answered. */
async function prepare(orgId: string, client: ClientForOutOfHours | null, conversationId: string, now: Date): Promise<Prepared | { skip: OutOfHoursSkip }> {
  if (client && (await isHandledByHomeworker(client, orgId))) return { skip: "homeworker" };
  const branch = await resolveBranch(orgId, client);
  if (!branch || !hasOpeningHours(branch.openingHours)) return { skip: "no_opening_hours" };
  const schedule = { openingHours: branch.openingHours, bankHolidaysOpen: branch.bankHolidaysOpen };
  const periodStart = closedPeriodStart(schedule, now);
  if (!periodStart) return { skip: isOpenAt(schedule, now) ? "shop_open" : "unreadable" };
  const periodKey = periodStart.toISOString();
  if (await autoMessagesRepository.hasLedgerRow({ orgId, purpose: OUT_OF_HOURS_PURPOSE, subjectType: OUT_OF_HOURS_SUBJECT, subjectId: conversationId, periodKey })) {
    return { skip: "already_sent" };
  }
  return { periodStart, periodKey };
}

/** A customer message arrived on WhatsApp, Messenger or Instagram (a SendSeven message.received event). */
async function handleSendSevenMessage(orgId: string, event: SsWebhookEvent, now: Date = new Date()): Promise<OutOfHoursResult> {
  if (!isCustomerInbound(event)) return skipped("not_customer_message");
  const message = event.data?.message;
  const conversationId = message?.conversation_id;
  if (!message || !conversationId) return skipped("not_customer_message");

  const body = await loadBody(orgId);
  if (!body) return skipped("rule_off");
  const org = await organizationRepository.findById(orgId);
  if (!org || org.isActive === false) return skipped("org_suspended");

  // Who is writing: the conversation's linked client, else a read-only match on the contact. Unknown = default branch.
  const state = await conversationStateRepository.find(conversationId);
  let clientId: string | null = state?.clientId ?? null;
  if (!clientId) {
    const contact = (event.data?.contact ?? {}) as { id?: string; name?: string | null; phone?: string | null; email?: string | null };
    clientId = await findExistingClientReadOnly(orgId, {
      id: message.contact_id ?? contact.id ?? "",
      name: contact.name ?? null,
      phone: contact.phone ?? null,
      email: contact.email ?? null,
    });
  }
  const client = clientId ? await outOfHoursRepository.findClient(orgId, clientId) : null;

  const prepared = await prepare(orgId, client, conversationId, now);
  if ("skip" in prepared) return skipped(prepared.skip);

  // One automatic voice: if the AI auto-reply would answer this conversation, it answers.
  const integration = await conversationIntegrationRepository.findByOrg(orgId);
  if (aiMayAnswer({ integration, state, clientAiEnabled: client?.aiReplyEnabled === true })) return skipped("ai_auto_reply");

  const config = await conversationIntegrationService.resolveConfig(orgId);
  if (!config) return skipped("not_connected");

  return runWithSendSevenConfigAsync(config, async (): Promise<OutOfHoursResult> => {
    const conversation = await conversationsRepository.getById(conversationId);
    if (!replyChannelOf(conversation.channel_type)) return skipped("channel_not_allowed");

    // Anyone (a colleague, the AI, an earlier automatic message) who already answered since the shop closed.
    const recent = await messagesRepository.list({ conversationId, page: 1, pageSize: RECENT_MESSAGES });
    if (answeredSince(Array.isArray(recent.items) ? recent.items : [], prepared.periodStart)) return skipped("staff_replied");

    // The lock: the ledger row goes in BEFORE the send, so a second simultaneous message loses here and sends nothing.
    const claim = await outOfHoursRepository.claimPeriod({ orgId, conversationId, periodKey: prepared.periodKey });
    if (claim === "unavailable") return skipped("ledger_unavailable");
    if (claim === "lost") return skipped("lost_race");

    try {
      // The same call the Inbox's staff send makes underneath (messagesService.send -> messagesRepository.send), minus its
      // "a human replied, pause the AI" step: this is neither a human nor the AI, so it must not hand the conversation over.
      const sent = await messagesRepository.send({
        conversation_id: conversationId,
        channel_id: message.channel_id ?? conversation.channel_id,
        message_type: "text",
        text: body,
        meta: { ...OUT_OF_HOURS_META },
      });
      // Mark it ours, so its message.sent echo is never read as "a colleague replied".
      if (sent?.id) await sendsevenWebhookRepository.markOurMessage(sent.id, orgId).catch((err) => console.warn("[out-of-hours] could not mark the message as ours:", err));
      void usageService.recordSendsevenSend(
        { orgId, source: "auto" },
        { type: "out_of_hours", channelId: message.channel_id ?? conversation.channel_id, channelType: conversation.channel_type },
      );
      try {
        realtimeService.publish(orgId, { type: "message.sent", conversationId });
      } catch (err) {
        console.warn(`[out-of-hours] realtime publish failed for ${conversationId}:`, err);
      }
      return { status: "sent" };
    } catch (err) {
      console.error(`[out-of-hours] reply to conversation ${conversationId} failed (not retried this closed period):`, err);
      return { status: "send_failed" };
    }
  });
}

/** A customer wrote in the Customer Hub (portal_messages row already saved). The conversation is "portal:<clientId>". */
async function handlePortalMessage(clientId: string, now: Date = new Date()): Promise<OutOfHoursResult> {
  const client = await outOfHoursRepository.findClientAnyOrg(clientId);
  if (!client?.orgId) return skipped("client_not_found");
  const orgId = client.orgId;

  const body = await loadBody(orgId);
  if (!body) return skipped("rule_off");
  const org = await organizationRepository.findById(orgId);
  if (!org || org.isActive === false) return skipped("org_suspended");

  const conversationId = portalConversationId(clientId);
  const prepared = await prepare(orgId, client, conversationId, now);
  if ("skip" in prepared) return skipped(prepared.skip);

  if (await outOfHoursRepository.hasPortalAgentMessageSince(clientId, prepared.periodStart)) return skipped("staff_replied");

  const claim = await outOfHoursRepository.claimPeriod({ orgId, conversationId, periodKey: prepared.periodKey });
  if (claim === "unavailable") return skipped("ledger_unavailable");
  if (claim === "lost") return skipped("lost_race");

  try {
    await portalInboxService.replyAutomatic(orgId, clientId, body);
    return { status: "sent" };
  } catch (err) {
    console.error(`[out-of-hours] portal reply to client ${clientId} failed (not retried this closed period):`, err);
    return { status: "send_failed" };
  }
}

export const outOfHoursService = { handleSendSevenMessage, handlePortalMessage };
