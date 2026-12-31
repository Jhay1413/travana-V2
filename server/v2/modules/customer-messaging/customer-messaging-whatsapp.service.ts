import { AppError } from "../../utils/error-handler";
import { runWithSendSevenConfigAsync } from "../../utils/sendseven";
import { channelNeedsReconnect } from "../channels/channel-health";
import { channelsService } from "../channels/channels.service";
import type { SsChannelHealth } from "../channels/channels.types";
import { conversationIntegrationService } from "../conversation-integration/conversation-integration.service";
import { buildContextForClient, normalisePhone } from "../sms/sms.service";
import { usageService } from "../usage/usage.service";
import { pickWhatsappChannel, resolveVariableValues, sendTemplate, templateRecipient, type VariableContext } from "../whatsapp-templates/whatsapp-delivery.service";
import { relinkAfterPhoneSend } from "../whatsapp-templates/whatsapp-recipient.service";
import { whatsappSettingsService } from "../whatsapp-templates/whatsapp-settings.service";
import { autoMessagesGate } from "../auto-messages/auto-messages-gate.service";
import { customerMessagingRepository, LogUnavailableError, type MessagingClient } from "./customer-messaging.repository";
import { smsRowMatchesPurpose } from "./customer-messaging.purposes";
import type { WhatsappTemplateVariable } from "@shared/schema";
import type { DispatchInput, ScheduledPurpose, SkipReason } from "./customer-messaging.types";

// The WhatsApp branch of automatic customer messages. Always the agency's approved template for the message
// type, always to the customer's own phone on file (never a linked contact's other number), and never an SMS. A customer
// linked to a contact with a different number is re-linked to the number just messaged.
// Anything that cannot go is skipped with a reason; nothing falls back to another channel.

/** `reservationId` is set once the send was reserved in the log (pending); the dispatcher then settles that row. */
export type BranchOutcome =
  | { status: "sent"; templateName: string; providerMessageId: string | null; reservationId?: string }
  | { status: "skipped"; reason: SkipReason; templateName?: string; reservationId?: string };

const skip = (reason: SkipReason, templateName?: string, reservationId?: string): BranchOutcome => ({
  status: "skipped",
  reason,
  ...(templateName ? { templateName } : {}),
  ...(reservationId ? { reservationId } : {}),
});

/** Event triggers pass their own window; without one, a retried event is still held to the SMS window. */
const AUTO_USAGE_SOURCE = "auto" as const;
const DEFAULT_DEDUPE_WINDOW_MS = 5 * 60 * 1000;

export function dedupeKeyFor(input: { purpose: string; context: Pick<DispatchInput["context"], "bookingId"> }): string {
  return input.context.bookingId ? `${input.purpose}:${input.context.bookingId}` : input.purpose;
}

/**
 * "Handled by a homeworker": the client sits in a homeworker branch (branches.branch_type = 'homeworker'), or
 * the user who created the client holds the homeworker role in this agency; and, when the send names a booking,
 * the same two tests on that booking's deal (its branch, and the agent who owns it).
 */
export async function isHandledByHomeworker(client: MessagingClient, orgId: string, bookingId?: string): Promise<boolean> {
  const branchIds = client.branchId ? [client.branchId] : [];
  const userIds = client.createdBy ? [client.createdBy] : [];
  if (bookingId) {
    const owner = await customerMessagingRepository.findBookingOwner(client.id, bookingId);
    if (owner?.branchId) branchIds.push(owner.branchId);
    if (owner?.userId) userIds.push(owner.userId);
  }
  return customerMessagingRepository.hasHomeworkerOwner({ orgId, branchIds, userIds });
}

/**
 * Is this message type on? A saved Messages-page rule (auto_message_rules) decides when the agency has one; with no
 * rule the SMS template row's active flag decides, exactly as before the page existed. A rule that cannot be read
 * means off. Checked first, so an agency that has the type switched off costs no further queries and leaves no log rows.
 */
export async function isSwitchedOn(input: Pick<DispatchInput, "orgId" | "purpose" | "context">): Promise<boolean> {
  const verdict = await autoMessagesGate.ruleVerdict({
    orgId: input.orgId,
    purpose: input.purpose,
    triggerDaysBefore: input.context.triggerDaysBefore,
    bookingId: input.context.bookingId,
  });
  if (verdict === "on") return true;
  if (verdict === "off") return false;
  const rows = await customerMessagingRepository.listActiveSwitchRows(input.orgId);
  return rows.some(
    (r) => smsRowMatchesPurpose(r, input.purpose) && (input.context.triggerDaysBefore === undefined || r.triggerDaysBefore === input.context.triggerDaysBefore),
  );
}

/**
 * A Messages-page message that carries its own template (quote follow-up, welcome home, birthday). The template, its
 * mapping and the values come from the caller (the scheduled sweep), never from purpose_templates. Only the agency's
 * saved rule can switch these on: there is no legacy SMS row to fall back to.
 */
export interface ScheduledTemplate {
  templateName: string;
  language: string;
  channelId: string;
  variables: Record<string, WhatsappTemplateVariable>;
  /** What the variables resolve to (destination, dates, links...), built from the subject (quote, booking or client). */
  values: Omit<VariableContext, "orgId" | "clientFirstName">;
  /** Per-subject duplicate key for customer_message_log, e.g. "quote_follow_up:<quoteId>". */
  dedupeKey: string;
}

export type ScheduledDispatchInput = Omit<DispatchInput, "purpose" | "channel"> & { purpose: ScheduledPurpose };

export function sendAutoWhatsapp(input: DispatchInput): Promise<BranchOutcome> {
  return sendWhatsappTemplate(input, null);
}

/** The scheduled messages' WhatsApp send: every skip of sendAutoWhatsapp applies, with the rule's template. WhatsApp only. */
export function sendScheduledWhatsapp(input: ScheduledDispatchInput, template: ScheduledTemplate): Promise<BranchOutcome> {
  return sendWhatsappTemplate(input, template);
}

type CoreInput = Omit<DispatchInput, "purpose"> & { purpose: DispatchInput["purpose"] | ScheduledPurpose };

async function sendWhatsappTemplate(input: CoreInput, scheduled: ScheduledTemplate | null): Promise<BranchOutcome> {
  const { orgId, clientId, purpose, context } = input;

  if (scheduled) {
    // Only an enabled rule switches these on. No rule, a disabled rule or an unreadable rule all mean off.
    const verdict = await autoMessagesGate.ruleVerdict({ orgId, purpose });
    if (verdict !== "on") return skip("switched_off");
  } else if (!(await isSwitchedOn(input as DispatchInput))) return skip("switched_off");
  const client = await customerMessagingRepository.findClient(clientId);
  if (!client || client.orgId !== orgId) return skip("client_not_found");
  if (!(await customerMessagingRepository.isOrgActive(orgId))) return skip("org_suspended");
  if (!client.smsOptIn) return skip("opted_out");
  const phone = normalisePhone(client.phoneNumber);
  if (!phone) return skip("no_phone");
  if (await isHandledByHomeworker(client, orgId, context.bookingId)) return skip("homeworker");

  // The duplicate guard reads the log; with no log table nothing is sent (SMS is unaffected).
  try {
    const since = context.dedupeSince ?? new Date(Date.now() - DEFAULT_DEDUPE_WINDOW_MS);
    if (await customerMessagingRepository.hasRecentSent({ orgId, clientId, purpose, dedupeKey: scheduled?.dedupeKey ?? dedupeKeyFor(input), since })) return skip("duplicate");
  } catch (err) {
    if (err instanceof LogUnavailableError) return skip("log_unavailable");
    throw err;
  }

  const config = scheduled
    ? { templateName: scheduled.templateName, language: scheduled.language, channelId: scheduled.channelId, variables: scheduled.variables }
    : (await whatsappSettingsService.getPurposeTemplates(orgId))[purpose as DispatchInput["purpose"]];
  const templateName = config?.templateName ?? null;
  if (!config || !templateName) return skip("no_template");

  const integration = await conversationIntegrationService.resolveConfig(orgId);
  // No workspace for this agency: fail closed, never another tenant's token.
  if (!integration) return skip("not_connected", templateName);

  return runWithSendSevenConfigAsync(integration, async (): Promise<BranchOutcome> => {
    let channels;
    try {
      channels = await channelsService.listChannels(true);
    } catch (err) {
      console.warn(`[customer-messaging] could not list channels for org ${orgId}:`, err instanceof AppError ? err.message : err);
      return skip("not_connected", templateName);
    }
    const channel = pickWhatsappChannel(channels, config.channelId);
    if (!channel) return skip("no_channel", templateName);

    // A number Meta has disconnected would only refuse the send: skip it, with a reason, instead of attempting it.
    // If the health report itself cannot be read, send as before: a health outage must not stop messages.
    let health: SsChannelHealth | null = null;
    try {
      health = await channelsService.channelHealth();
    } catch (err) {
      console.warn(`[customer-messaging] could not read channel health for org ${orgId}:`, err instanceof AppError ? err.message : err);
    }
    if (channelNeedsReconnect(channel, health)) return skip("needs_reconnect", templateName);

    let reservationId: string | undefined;
    try {
      let variableValues: Record<string, string>;
      if (scheduled) {
        variableValues = await resolveVariableValues(config.variables, { ...scheduled.values, orgId, clientFirstName: client.firstName });
      } else {
        const ctx = await buildContextForClient(client, { bookingId: context.bookingId });
        variableValues = await resolveVariableValues(config.variables, {
          orgId,
          clientFirstName: client.firstName,
          destination: ctx.destination,
          bookingReference: ctx.hays_ref || ctx.supplier_ref,
          departureDate: ctx.departure_date,
          portalLink: ctx.portal_link ?? undefined,
          balanceDueDate: ctx.balance_due_date,
        });
      }
      // Reserve before sending: under a lock, a recent sent or pending row (either channel) is a duplicate; otherwise this
      // send is written as pending first, so a second request cannot pass the check while this one is in flight.
      try {
        const reserved = await customerMessagingRepository.reserveSend({
          since: context.dedupeSince ?? new Date(Date.now() - DEFAULT_DEDUPE_WINDOW_MS),
          row: {
            orgId,
            clientId,
            purpose,
            channel: "whatsapp",
            status: "pending",
            templateName,
            triggerSource: input.triggerSource.slice(0, 80),
            triggeredBy: input.actorId ?? null,
            dedupeKey: scheduled?.dedupeKey ?? dedupeKeyFor(input),
          },
        });
        if (!reserved) return skip("duplicate", templateName);
        reservationId = reserved.id;
      } catch (err) {
        if (err instanceof LogUnavailableError) return skip("log_unavailable", templateName);
        throw err;
      }
      const res = await sendTemplate({
        templateName,
        language: config.language,
        channelId: channel.id,
        // The customer's phone on file only: no contact, no conversation.
        recipient: templateRecipient({ conversationId: null, contactId: null, phone }),
        variableValues,
      });
      if (res.success !== true) {
        console.warn(`[customer-messaging] template "${templateName}" rejected: ${res.error_details ?? res.error ?? "unknown error"}`);
        return skip("send_failed", templateName, reservationId);
      }
      void usageService.recordSendsevenSend(
        { orgId, source: AUTO_USAGE_SOURCE },
        { type: purpose, channelId: channel.id, channelType: "whatsapp", dedupeKey: `reservation:${reservationId}` },
      );
      await relinkAfterPhoneSend({ orgId, clientId, profilePhone: phone, conversationId: res.conversation_id, userId: input.actorId ?? null });
      return { status: "sent", templateName, providerMessageId: res.message_id ?? res.external_id ?? null, ...(reservationId ? { reservationId } : {}) };
    } catch (err) {
      console.warn(`[customer-messaging] WhatsApp send failed for org ${orgId}:`, err instanceof AppError ? err.message : err);
      return skip("send_failed", templateName, reservationId);
    }
  });
}
