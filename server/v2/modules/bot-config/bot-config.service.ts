import { conversationIntegrationRepository } from "../conversation-integration/conversation-integration.repository";
import { sendsevenWebhookService } from "../sendseven-webhook/sendseven-webhook.service";
import { botConfigRepository, type BotConfigInput } from "./bot-config.repository";
import type { OrgBotConfig } from "@shared/schema";
import { activityLogService } from "../activity-log/activity-log.service";

// Combined view of the bot: its persona/config (org_bot_config) + the live
// auto-reply status (sendseven_integrations). `provisioned` tells the UI whether
// a SendSeven sub-account exists yet (required before enabling).
export interface BotStatus {
  config: OrgBotConfig | null;
  autoReply: {
    enabled: boolean;
    mode: string;
    provisioned: boolean;
    /** Webhook registered with SendSeven. Independent of `enabled`: connected
     *  with the bot off = live inbox updates, no AI replies. */
    webhookConnected: boolean;
  };
}

/**
 * What an agency owner may see: the live connection / auto-reply state for the Integrations
 * "Real-time messages" card. The bot persona, rules and greeting belong to the Super Admin.
 */
function agencyView(status: BotStatus): BotStatus {
  return { ...status, config: null };
}

export const botConfigService = {
  async getAgencyStatus(orgId: string): Promise<BotStatus> {
    return agencyView(await this.getStatus(orgId));
  },

  async getStatus(orgId: string): Promise<BotStatus> {
    const [config, integration] = await Promise.all([
      botConfigRepository.findByOrg(orgId),
      conversationIntegrationRepository.findByOrg(orgId),
    ]);
    // "provisioned" = the webhook can be registered: the org has a SendSeven
    // connection (a linked tenant, a manual token, or the global env fallback).
    const hasEnvFallback = !!(process.env.CONVERSATIONS_API_URL && process.env.CONVERSATIONS_API_TOKEN);
    const provisioned = !!integration?.tenantId || !!integration?.encryptedToken || hasEnvFallback;
    return {
      config,
      autoReply: {
        enabled: !!integration?.autoReplyEnabled,
        mode: integration?.autoReplyMode ?? "draft",
        provisioned,
        webhookConnected: !!integration?.webhookSecret,
      },
    };
  },

  async update(orgId: string, data: BotConfigInput, userId: string | null): Promise<BotStatus> {
    await botConfigRepository.upsert(orgId, data, userId);
    activityLogService.recordEntity({ orgId, userId }, "settings.ai.change", { type: "bot-config" }, { summary: "Changed the AI assistant settings", metadata: { fields: Object.keys(data) } });
    return this.getStatus(orgId);
  },

  // Turns the AI on (registering the webhook first if it isn't connected yet).
  async enable(orgId: string, mode: string | undefined): Promise<BotStatus> {
    await sendsevenWebhookService.setAutoReply(orgId, true, { mode });
    activityLogService.recordFromRequest({ action: "settings.ai.change", entityType: "bot-config", summary: "Switched the AI assistant on" }, { orgId });
    return this.getStatus(orgId);
  },

  // Silences the bot but LEAVES the webhook connected, so the inbox keeps
  // updating live. Use disconnectWebhook to stop deliveries entirely.
  async disable(orgId: string): Promise<BotStatus> {
    await sendsevenWebhookService.setAutoReply(orgId, false);
    activityLogService.recordFromRequest({ action: "settings.ai.change", entityType: "bot-config", summary: "Switched the AI assistant off" }, { orgId });
    return this.getStatus(orgId);
  },

  // The webhook switch itself — independent of the bot. No `autoReply` flag, so
  // connecting never changes the bot's state: a fresh org lands on the column
  // default (off) and re-connecting an existing one leaves it as the admin set it.
  async connectWebhook(orgId: string): Promise<BotStatus> {
    await sendsevenWebhookService.connectWebhook(orgId);
    activityLogService.recordFromRequest({ action: "settings.integration.change", entityType: "real-time", summary: "Switched real-time messages on" }, { orgId });
    return this.getAgencyStatus(orgId);
  },

  async disconnectWebhook(orgId: string): Promise<BotStatus> {
    await sendsevenWebhookService.disconnectWebhook(orgId);
    activityLogService.recordFromRequest({ action: "settings.integration.change", entityType: "real-time", summary: "Switched real-time messages off" }, { orgId });
    return this.getAgencyStatus(orgId);
  },

  async setMode(orgId: string, mode: string): Promise<BotStatus> {
    await conversationIntegrationRepository.setAutoReplyMode(orgId, mode);
    activityLogService.recordFromRequest({ action: "settings.ai.change", entityType: "bot-config", summary: "Changed the AI assistant reply mode", metadata: { mode } }, { orgId });
    return this.getStatus(orgId);
  },
};
