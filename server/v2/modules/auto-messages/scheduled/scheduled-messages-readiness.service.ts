import type { AutoMessageRule, WhatsappTemplateVariable } from "@shared/schema";
import type { AutoStateReason, MessageDetailKey } from "@shared/messages/message-centre.contract";
import { AppError } from "../../../utils/error-handler";
import { runWithSendSevenConfigAsync } from "../../../utils/sendseven";
import type { SsChannel, SsChannelHealth } from "../../channels/channels.types";
import { channelsService } from "../../channels/channels.service";
import { conversationIntegrationService } from "../../conversation-integration/conversation-integration.service";
import { mappingMatches } from "../../customer-messaging/customer-messaging-readiness.service";
import { whatsappTemplatesRepository } from "../../whatsapp-templates/whatsapp-templates.repository";
import { autoMessagesRepository } from "../auto-messages.repository";
import type { ScheduledKey } from "./scheduled-messages.types";

// "Is this message able to go out for this agency right now?" for the scheduled messages. A send needs the rule to
// name a template that Meta has APPROVED on a connected WhatsApp number, and the template's details must each be
// something this message can fill in. Anything that cannot be confirmed (SendSeven unreachable, details unreadable)
// is "not ready": nothing is sent on a guess.

/** Which saved-mapping source each detail resolves to, per message. A detail not listed cannot be filled in for that message. */
const SOURCE_BY_DETAIL: Record<ScheduledKey, Partial<Record<MessageDetailKey, WhatsappTemplateVariable["source"]>>> = {
  quote_follow_up: {
    first_name: "client_first_name",
    destination: "destination",
    departure_date: "departure_date",
    quote_valid_until: "quote_valid_until",
    agent_name: "agent_name",
    agency_name: "agency_name",
    quote_link: "quote_link",
  },
  welcome_home: {
    first_name: "client_first_name",
    destination: "destination",
    departure_date: "departure_date",
    booking_reference: "booking_reference",
    agent_name: "agent_name",
    agency_name: "agency_name",
    portal_link: "portal_link",
  },
  birthday: {
    first_name: "client_first_name",
    agent_name: "agent_name",
    agency_name: "agency_name",
    portal_link: "portal_link",
  },
};

/** details[i] is {{i+1}}. Null when any detail cannot be filled in for this message. */
export function variablesFromDetails(key: ScheduledKey, details: readonly string[]): Record<string, WhatsappTemplateVariable> | null {
  const table: Partial<Record<string, WhatsappTemplateVariable["source"]>> = SOURCE_BY_DETAIL[key];
  const variables: Record<string, WhatsappTemplateVariable> = {};
  for (let i = 0; i < details.length; i += 1) {
    const source = table[details[i] ?? ""];
    if (!source) return null;
    variables[String(i + 1)] = { source };
  }
  return variables;
}

export interface SendPlan {
  templateName: string;
  language: string;
  channelId: string;
  variables: Record<string, WhatsappTemplateVariable>;
}

export type PlanResult = { ok: true; plan: SendPlan } | { ok: false; reason: Exclude<AutoStateReason, null> };

function needsReconnect(channel: SsChannel, health: SsChannelHealth | null): boolean {
  return (health?.integrations ?? []).some(
    (i) =>
      i.connection_status === "disconnected" &&
      i.last_error === "token_invalidated" &&
      (i.id === channel.id || (i.channel_type.toLowerCase() === channel.channel_type.toLowerCase() && i.name === channel.name)),
  );
}

/**
 * Is the template named by the rule usable right now? Checks, in order: a template is chosen; its details are known
 * and fillable; the agency is connected to SendSeven; the chosen WhatsApp number is connected (and not awaiting a
 * reconnect); the template exists on that number, is APPROVED, and its placeholders match the details.
 */
export async function resolveSendPlan(key: ScheduledKey, rule: AutoMessageRule): Promise<PlanResult> {
  const { orgId } = rule;
  const name = rule.templateName?.trim();
  const channelId = rule.templateChannelId?.trim();
  const language = rule.templateLanguage?.trim();
  if (!name || !channelId || !language) return { ok: false, reason: "pick_template" };

  let details: string[] | null;
  try {
    details = await autoMessagesRepository.findLiveTemplateDetails(orgId, channelId, name);
  } catch (err) {
    console.warn(`[auto-messages/scheduled] could not read the template details for org ${orgId}:`, err);
    return { ok: false, reason: "mapping_mismatch" };
  }
  // A template not authored on the Messages page has no stored details: it can only be used when it has no placeholders.
  const variables = variablesFromDetails(key, details ?? []);
  if (!variables) return { ok: false, reason: "mapping_mismatch" };

  try {
    const integration = await conversationIntegrationService.resolveConfig(orgId);
    if (!integration) return { ok: false, reason: "not_connected" };
    return await runWithSendSevenConfigAsync(integration, async (): Promise<PlanResult> => {
      const channels = await channelsService.listChannels(true);
      const channel = channels.find((c) => c.id === channelId && c.channel_type === "whatsapp" && c.is_active === true && c.is_verified === true);
      if (!channel) return { ok: false, reason: "not_connected" };
      const health = await channelsService.channelHealth().catch(() => null);
      if (needsReconnect(channel, health)) return { ok: false, reason: "needs_reconnect" };
      const { templates } = await whatsappTemplatesRepository.list({ channel_id: channel.id });
      const template = templates.find((t) => t.name === name && (!language || t.language === language));
      if (!template) return { ok: false, reason: "template_missing" };
      if ((template.status ?? "").toUpperCase() !== "APPROVED") return { ok: false, reason: "template_not_approved" };
      if (!mappingMatches(template, { templateName: name, language, channelId, variables })) return { ok: false, reason: "mapping_mismatch" };
      return { ok: true, plan: { templateName: name, language, channelId: channel.id, variables } };
    });
  } catch (err) {
    console.warn(`[auto-messages/scheduled] could not confirm the template for org ${orgId}:`, err instanceof AppError ? err.message : err);
    return { ok: false, reason: "not_connected" };
  }
}

/**
 * The registry's checkReady: the cheap, no-network part (are the stored details something this message can fill in).
 * Never throws; null = nothing to report here (the page's own checks cover connection and approval).
 */
export async function checkDetailsReady(key: ScheduledKey, rule: AutoMessageRule | null): Promise<AutoStateReason | null> {
  if (!rule?.templateName || !rule.templateChannelId) return null;
  try {
    const details = await autoMessagesRepository.findLiveTemplateDetails(rule.orgId, rule.templateChannelId, rule.templateName);
    return variablesFromDetails(key, details ?? []) ? null : "mapping_mismatch";
  } catch {
    return null;
  }
}
