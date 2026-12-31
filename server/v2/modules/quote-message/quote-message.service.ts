import type { QuoteMessageSettings, TemplateStatus, TestSendResult } from "@shared/messages/message-centre.contract";
import { LIMITS } from "@shared/messages/message-centre.contract";
import { SAMPLE_VALUES } from "@shared/messages/details";
import { AppError } from "../../utils/error-handler";
import { createRecentSendGuard } from "../../utils/recent-send-guard";
import type { Scope } from "../../utils/scope";
import { neonClientService } from "../neon-client/neon-client.service";
import { organizationRepository } from "../organization/organization.repository";
import { quoteShareService } from "../quote-share/quote-share.service";
import { buildPublicQuoteMessage, isSmsConfigured, normalisePhone, resolveQuoteToken, sendSms } from "../sms/sms.service";
import { usageService } from "../usage/usage.service";
import { userRepository } from "../user/user.repository";
import { whatsappSettingsService } from "../whatsapp-templates/whatsapp-settings.service";
import { whatsappTemplatesService } from "../whatsapp-templates/whatsapp-templates.service";
import { quoteMessageRepository } from "./quote-message.repository";
import {
  DEFAULT_QUOTE_MESSAGE_BODY,
  linkValidUntilFrom,
  type QuoteMessageSaveInput,
  type QuoteSendOptions,
} from "./quote-message.types";
import { activityLogService } from "../activity-log/activity-log.service";

// Business rules for the quote link message. ONE message serves WhatsApp (inside the 24-hour window), text message
// and copy/paste. Until an agency saves its settings every send is exactly the built-in message and its link never ends.

const testGuard = createRecentSendGuard(60_000);
const TEST_DUPLICATE = "A test message was just sent. Wait a minute before sending another.";

function formatUkDate(date: Date): string {
  return date.toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "Europe/London" });
}

/** The agency's phone from its saved profile; null when none is set. */
export function shopPhoneOf(settings: unknown): string | null {
  if (typeof settings !== "object" || settings === null) return null;
  const profile = (settings as { profile?: unknown }).profile;
  if (typeof profile !== "object" || profile === null) return null;
  const phone = (profile as { phone?: unknown }).phone;
  return typeof phone === "string" && phone.trim() ? phone.trim().slice(0, 40) : null;
}

function statusOf(raw: string | null | undefined): TemplateStatus {
  switch ((raw ?? "").toUpperCase()) {
    case "APPROVED": return "approved";
    case "REJECTED": return "rejected";
    case "PAUSED": return "paused";
    case "DISABLED": return "disabled";
    default: return "pending";
  }
}

/** The quote template named in the WhatsApp settings with its status at Meta; null when none or it cannot be read. */
async function quoteTemplateInfo(orgId: string): Promise<QuoteMessageSettings["whatsappTemplate"]> {
  const settings = await whatsappSettingsService.getQuote(orgId);
  if (!settings.templateName) return null;
  try {
    const list = await whatsappTemplatesService.list(settings.channelId ? { channel_id: settings.channelId } : {});
    const found = list.templates.find((t) => t.name === settings.templateName);
    return found ? { name: settings.templateName, status: statusOf(found.status) } : null;
  } catch {
    return null;
  }
}

async function agentFirstName(userId: string): Promise<string | null> {
  const u = await userRepository.findById(userId);
  if (!u) return null;
  return u.firstName?.trim() || u.name?.trim() || null;
}

export const quoteMessageService = {
  /**
   * The agency that owns the quote, so a platform admin sending another agency's quote uses THAT agency's settings,
   * sign-off, shop phone and name. Falls back to the caller's own agency when the owner cannot be found.
   */
  async orgIdForQuote(quoteId: string, fallbackOrgId: string | null): Promise<string | null> {
    try {
      return (await quoteMessageRepository.findOrgIdByQuote(quoteId)) ?? fallbackOrgId;
    } catch (err) {
      console.warn("[quote-message] quote owner could not be read; using the caller's agency", err instanceof Error ? err.message : err);
      return fallbackOrgId;
    }
  },

  async get(orgId: string): Promise<QuoteMessageSettings> {
    const row = await quoteMessageRepository.findByOrg(orgId);
    return {
      body: row?.body ?? DEFAULT_QUOTE_MESSAGE_BODY,
      isDefault: !row?.body,
      signOffWithAgentName: row?.signOffAgent ?? false,
      linkDays: row?.linkDays ?? LIMITS.linkDaysDefault,
      whatsappTemplate: await quoteTemplateInfo(orgId),
    };
  },

  async save(orgId: string, input: QuoteMessageSaveInput, userId: string | null): Promise<QuoteMessageSettings> {
    // The built-in wording is stored as "no custom body", so it keeps following any later change to the built-in text.
    const body = input.body === DEFAULT_QUOTE_MESSAGE_BODY ? null : input.body;
    await quoteMessageRepository.upsert(orgId, { body, signOffAgent: input.signOffWithAgentName, linkDays: input.linkDays }, userId);
    activityLogService.recordEntity({ orgId, userId }, "settings.messages.change", { type: "quote-message" }, { summary: "Changed the quote message settings", metadata: { linkDays: input.linkDays, signOffWithAgentName: input.signOffWithAgentName } });
    return this.get(orgId);
  },

  /**
   * What a quote send must pass to the message builder, or null when the agency has no saved settings (or the table
   * is not there yet): then the send is exactly the built-in message. A settings read that fails for any other reason
   * also sends the built-in message: it is a person pressing Send, never an automatic message.
   */
  async getSendOptions(orgId: string, userId: string, quoteId: string, now: Date = new Date()): Promise<QuoteSendOptions | null> {
    let row;
    try {
      row = await quoteMessageRepository.findByOrg(orgId);
    } catch (err) {
      console.warn("[quote-message] settings could not be read; sending the built-in message", err instanceof Error ? err.message : err);
      return null;
    }
    if (!row) return null;
    const body = row.body;
    const org = await organizationRepository.findById(orgId);
    const needsAgent = row.signOffAgent || (body?.includes("agent_name") ?? false);
    const agentName = needsAgent ? await agentFirstName(userId) : null;
    const destination = body?.includes("destination") ? await quoteMessageRepository.findDestination(quoteId) : null;
    return {
      body,
      signOffName: row.signOffAgent ? agentName : null,
      details: {
        destination,
        validUntil: formatUkDate(linkValidUntilFrom(now, row.linkDays)),
        shopPhone: shopPhoneOf(org?.settings),
        agentName,
      },
    };
  },

  /** The exact text staff would send for this quote and client right now, plus the link. Sends nothing. */
  async render(orgId: string, userId: string, scope: Scope, quoteId: string, clientId: string): Promise<{ text: string; quoteUrl: string }> {
    await quoteShareService.verifyAccess(quoteId, userId, scope);
    const client = await neonClientService.getNeonClientById(clientId, scope);
    const quote = await resolveQuoteToken(clientId, quoteId);
    if (!quote) throw new AppError("This quote has no link yet", 409);
    const ownerOrgId = (await this.orgIdForQuote(quoteId, orgId)) ?? orgId;
    const org = await organizationRepository.findById(ownerOrgId);
    const options = await this.getSendOptions(ownerOrgId, userId, quoteId);
    return buildPublicQuoteMessage({
      firstName: client.firstName,
      token: quote.token,
      companyName: org?.name ?? null,
      body: options?.body ?? null,
      signOffName: options?.signOffName ?? null,
      ...(options ? { details: options.details } : {}),
    });
  },

  /**
   * Sends the saved message, as it would go out, by text to the CALLER'S OWN saved mobile number. No recipient is ever
   * taken from the request. One test per minute per person. Answers "not_sent" with a plain sentence when it cannot.
   */
  async testSend(orgId: string, userId: string): Promise<TestSendResult> {
    const notSent = (message: string): TestSendResult => ({ status: "not_sent", channel: "sms", message });
    const user = await userRepository.findById(userId);
    const phone = normalisePhone(user?.phoneNumber);
    if (!user || !phone) return notSent("There is no mobile number saved on your profile. Add it to your profile, then send the test again.");
    if (!isSmsConfigured()) return notSent("Text messages are not set up yet, so no test was sent.");

    const guardKey = `${orgId}:${userId}`;
    testGuard.assert(guardKey, TEST_DUPLICATE);

    const row = await quoteMessageRepository.findByOrg(orgId);
    const org = await organizationRepository.findById(orgId);
    const name = user.firstName?.trim() || user.name?.trim() || null;
    const { text } = buildPublicQuoteMessage({
      firstName: name,
      token: "test",
      companyName: org?.name ?? null,
      body: row?.body ?? null,
      signOffName: row?.signOffAgent ? name : null,
      details: {
        destination: SAMPLE_VALUES.destination,
        validUntil: formatUkDate(linkValidUntilFrom(new Date(), row?.linkDays ?? LIMITS.linkDaysDefault)),
        shopPhone: shopPhoneOf(org?.settings),
        agentName: name,
      },
    });
    try {
      await sendSms({ to: phone, body: `Test: ${text}` });
    } catch (err) {
      console.warn("[quote-message] test send failed", err instanceof Error ? err.message : err);
      return notSent("The test message could not be sent. Please try again in a moment.");
    }
    await usageService.recordUsage({ orgId, metric: "sms", type: "test", source: "manual", userId, channel: "sms" });
    testGuard.record(guardKey);
    return { status: "sent", channel: "sms", message: `Test sent to your mobile number ending ${phone.slice(-4)}.` };
  },
};
