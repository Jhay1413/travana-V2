import { AppError } from "../../utils/error-handler";
import { holdsHomeworkerRole, type Scope } from "../../utils/scope";
import { isSendSevenConfigured } from "../../utils/sendseven";
import { autoMessagesService, type StaffMessageWording } from "../auto-messages/auto-messages.service";
import { channelsService } from "../channels/channels.service";
import { conversationsService } from "../conversations/conversations.service";
import { messagesService } from "../messages/messages.service";
import { neonClientService } from "../neon-client/neon-client.service";
import { isSmsConfigured, mergeTemplate, normalisePhone, sendTrackedSms } from "../sms/sms.service";
import {
  isWindowClosed,
  isWindowMessage,
  isWindowRejection,
  linkClientToConversationContact,
  pickWhatsappChannel,
  resolveVariableValues,
  sendTemplate,
} from "../whatsapp-templates/whatsapp-delivery.service";
import { resolveWhatsappRecipient } from "../whatsapp-templates/whatsapp-recipient.service";
import type { CheckExistingResponse } from "../quote-share/quote-share.types";
import { SKIP_REASON_TEXT } from "./customer-messaging.reasons";
import { customerMessagingService } from "./customer-messaging.service";
import type { BalancePurpose, SkipReason } from "./customer-messaging.types";

// A staff member pressed a balance reminder (or moved a due date and ticked "tell the client"). The order for one customer:
//   1. WhatsApp through the agency's SendSeven: plain text inside the 24-hour window, else the approved template of the rule.
//   2. SMS (own wording) when WhatsApp cannot go, an SMS provider is set up and the customer has not opted out.
//   3. Single sends only: a wa.me hand-over with the text (counts as sent, "fallback"). A bulk send reports "not sent".
// An opted-out customer is never messaged on any channel. Every outcome is written to customer_message_log (trigger
// "staff"). Tests stub SendSeven and SMS; nothing here is ever called with a real provider from a test.

export const BALANCE_TRIGGER_SOURCE = "staff";

/** The wording used when the agency has not written its own (details are `{{key}}` names, filled by mergeTemplate). */
export const DEFAULT_BALANCE_TEXT: Record<BalancePurpose, string> = {
  balance_chase_1:
    "Hi {{first_name}}, a friendly reminder from {{agency_name}}: the balance of {{balance_amount}} for your {{destination}} holiday (ref {{booking_reference}}) is due on {{balance_due_date}}. Please call us on {{shop_phone}} to pay. Thank you.",
  balance_chase_2:
    "Hi {{first_name}}, we haven't yet received the balance of {{balance_amount}} for your {{destination}} holiday (ref {{booking_reference}}), due {{balance_due_date}}. Please call {{shop_phone}} so your booking stays secure.",
  balance_chase_final:
    "Hi {{first_name}}, this is our final reminder: {{balance_amount}} is still owed for your {{destination}} holiday departing {{departure_date}} (ref {{booking_reference}}). Please call {{shop_phone}} today.",
  balance_new_date:
    "Hi {{first_name}}, as agreed, the balance of {{balance_amount}} for your {{destination}} holiday (ref {{booking_reference}}) is now due on {{balance_due_date}}. Any questions, call {{shop_phone}}.",
};

export interface BalanceMessageFacts {
  firstName: string | null;
  destination: string | null;
  bookingReference: string;
  /** Already formatted, e.g. "14 March 2027". */
  departureDate: string;
  balanceDueDate: string;
  /** Already formatted, e.g. "£850". */
  balanceAmount: string;
  agencyName: string | null;
  shopPhone: string | null;
}

export interface BalanceMessageInput {
  scope: Scope;
  purpose: BalancePurpose;
  clientId: string;
  facts: BalanceMessageFacts;
  /** Staff choice: only that channel is tried. Absent = WhatsApp, then SMS, then the hand-over. */
  channel?: "whatsapp" | "sms";
  /** Single sends hand the text over as a wa.me link when nothing could be delivered; bulk never does. */
  allowHandOver: boolean;
}

export type BalanceSendResult =
  | { status: "sent"; channel: "whatsapp" | "sms" }
  | { status: "not_sent"; channel: "whatsapp" | "sms"; reason: SkipReason; message: string }
  | { status: "fallback"; channel: "whatsapp"; text: string; waLink: string };

const capitalise = (text: string): string => text.charAt(0).toUpperCase() + text.slice(1);

export function notSent(channel: "whatsapp" | "sms", reason: SkipReason): BalanceSendResult {
  return { status: "not_sent", channel, reason, message: `${capitalise(SKIP_REASON_TEXT[reason])}.` };
}

export function waLinkFor(phone: string, text: string): string {
  return `https://wa.me/${phone.replace(/\D/g, "")}?text=${encodeURIComponent(text)}`;
}

function renderText(wording: StaffMessageWording, purpose: BalancePurpose, f: BalanceMessageFacts): string {
  return mergeTemplate(wording.smsBody ?? DEFAULT_BALANCE_TEXT[purpose], {
    first_name: f.firstName ?? "there",
    destination: f.destination ?? "your",
    booking_reference: f.bookingReference,
    departure_date: f.departureDate,
    balance_due_date: f.balanceDueDate,
    balance_amount: f.balanceAmount,
    agency_name: f.agencyName ?? "your travel agent",
    shop_phone: f.shopPhone ?? "us",
  });
}

type WhatsappAttempt = { ok: true } | { ok: false; reason: SkipReason };

interface SendCtx {
  input: BalanceMessageInput;
  orgId: string;
  userId: string;
  clientFirstName: string | null;
  phone: string;
  wording: StaffMessageWording;
  text: string;
}

/** WhatsApp through SendSeven. Never throws: any failure is a reason the next step can act on. */
async function viaWhatsapp(c: SendCtx): Promise<WhatsappAttempt> {
  // Homeworkers are barred from SendSeven everywhere.
  if (holdsHomeworkerRole(c.input.scope)) return { ok: false, reason: "homeworker" };
  if (!isSendSevenConfigured()) return { ok: false, reason: "not_configured" };
  const { wording, input } = c;
  try {
    const channel = pickWhatsappChannel(await channelsService.listChannels(true), wording.template?.channelId ?? null);
    if (!channel) return { ok: false, reason: "no_channel" };
    // The profile number wins over a linked contact with a different one.
    const recipient = await resolveWhatsappRecipient({ orgId: c.orgId, clientId: input.clientId, profilePhone: c.phone });
    const relink = async (conversationId: string | null | undefined): Promise<void> => {
      if (recipient.replacesContactId) await linkClientToConversationContact(conversationId, input.clientId, input.scope);
    };

    const viaTemplate = async (conversationId: string | null): Promise<WhatsappAttempt> => {
      if (!wording.template) return { ok: false, reason: "no_template" };
      const variableValues = await resolveVariableValues(wording.template.variables, {
        orgId: c.orgId,
        userId: c.userId,
        clientFirstName: c.clientFirstName,
        destination: input.facts.destination,
        bookingReference: input.facts.bookingReference,
        departureDate: input.facts.departureDate,
        balanceDueDate: input.facts.balanceDueDate,
        balanceAmount: input.facts.balanceAmount,
      });
      const res = await sendTemplate({
        templateName: wording.template.name,
        language: wording.template.language,
        channelId: channel.id,
        recipient: conversationId ? { conversation_id: conversationId } : { whatsapp_id: c.phone.replace(/^\+/, "") },
        variableValues,
      });
      if (res.success !== true) return { ok: false, reason: "send_failed" };
      await messagesService.afterStaffSend(c.orgId, res.conversation_id, c.userId, {
        type: "balance_reminder",
        branchId: input.scope.branchId,
        channelId: channel.id,
        channelType: "whatsapp",
      });
      await relink(res.conversation_id);
      return { ok: true };
    };

    if (!recipient.contactId) return await viaTemplate(null);
    const existing = (await conversationsService.checkExisting({ contact_id: recipient.contactId, channel_id: channel.id })) as CheckExistingResponse;
    const conversationId = existing.has_existing_open ? existing.existing_open_conversation_id ?? null : null;
    if (isWindowClosed(existing) || !conversationId) return await viaTemplate(conversationId);
    try {
      const sent = await messagesService.send(c.orgId, { conversation_id: conversationId, channel_id: channel.id, message_type: "text", text: c.text }, c.userId, {
        type: "balance_reminder",
        branchId: input.scope.branchId,
        channelType: "whatsapp",
      });
      if (sent?.status === "failed" || sent?.error_message) {
        if (sent.error_message && isWindowMessage(sent.error_message)) return await viaTemplate(conversationId);
        return { ok: false, reason: "send_failed" };
      }
      await relink(conversationId);
      return { ok: true };
    } catch (err) {
      if (isWindowRejection(err)) return await viaTemplate(conversationId);
      throw err;
    }
  } catch (err) {
    console.warn(`[balance-send] WhatsApp failed${err instanceof AppError ? ` (${err.statusCode})` : ""}:`, err instanceof Error ? err.message : err);
    return { ok: false, reason: "send_failed" };
  }
}

async function viaSms(c: SendCtx, orgName: string): Promise<{ ok: true } | { ok: false; reason: SkipReason }> {
  if (!isSmsConfigured()) return { ok: false, reason: "not_configured" };
  const outcome = await sendTrackedSms({
    orgId: c.orgId,
    templateId: null,
    templateName: orgName,
    clientId: c.input.clientId,
    clientName: c.clientFirstName ?? "",
    phone: c.phone,
    body: c.text,
    triggerSource: `staff.${c.input.purpose}`,
    triggeredBy: c.userId,
    triggeredByName: "staff",
    usageType: "balance_reminder",
    userId: c.userId,
  });
  return outcome.ok ? { ok: true } : { ok: false, reason: "send_failed" };
}

async function log(c: SendCtx, channel: "whatsapp" | "sms", outcome: { status: "sent" } | { status: "skipped"; reason: SkipReason }): Promise<void> {
  await customerMessagingService.recordOutcome({
    orgId: c.orgId,
    clientId: c.input.clientId,
    purpose: c.input.purpose,
    channel,
    triggerSource: BALANCE_TRIGGER_SOURCE,
    actorId: c.userId,
    templateName: channel === "whatsapp" ? c.wording.template?.name ?? null : null,
    outcome,
  });
}

async function send(input: BalanceMessageInput): Promise<BalanceSendResult> {
  const { scope } = input;
  if (!scope.orgId || !scope.userId) throw new AppError("No organisation in scope", 400);
  // Scope-enforced: a client the caller cannot see reads as not found.
  const client = await neonClientService.getNeonClientById(input.clientId, scope);
  const first: "whatsapp" | "sms" = input.channel ?? "whatsapp";
  const phone = normalisePhone(client.phoneNumber);
  const wording = await autoMessagesService.staffMessageWording(scope.orgId, input.purpose);
  const c: SendCtx = {
    input,
    orgId: scope.orgId,
    userId: scope.userId,
    clientFirstName: client.firstName ?? null,
    phone: phone ?? "",
    wording,
    text: renderText(wording, input.purpose, { ...input.facts, firstName: input.facts.firstName ?? client.firstName ?? null }),
  };
  if (!client.smsOptIn) {
    await log(c, first, { status: "skipped", reason: "opted_out" });
    return notSent(first, "opted_out");
  }
  if (!phone) {
    await log(c, first, { status: "skipped", reason: "no_phone" });
    return notSent(first, "no_phone");
  }

  let lastReason: SkipReason = "send_failed";
  if (input.channel !== "sms") {
    const wa = await viaWhatsapp(c);
    if (wa.ok) {
      await log(c, "whatsapp", { status: "sent" });
      return { status: "sent", channel: "whatsapp" };
    }
    lastReason = wa.reason;
    await log(c, "whatsapp", { status: "skipped", reason: wa.reason });
  }
  if (input.channel !== "whatsapp") {
    const sms = await viaSms(c, c.input.facts.agencyName ?? "Balance reminder");
    if (sms.ok) {
      await log(c, "sms", { status: "sent" });
      return { status: "sent", channel: "sms" };
    }
    lastReason = sms.reason;
    await log(c, "sms", { status: "skipped", reason: sms.reason });
  }
  if (input.allowHandOver && input.channel !== "sms") {
    await log(c, "whatsapp", { status: "skipped", reason: "staff_fallback" });
    return { status: "fallback", channel: "whatsapp", text: c.text, waLink: waLinkFor(phone, c.text) };
  }
  return notSent(input.channel ?? "whatsapp", lastReason);
}

export const customerMessagingBalanceSendService = { send };
