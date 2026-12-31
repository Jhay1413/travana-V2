import { describe, it, expect, vi, beforeEach } from "vitest";

// The REAL sendScheduledWhatsapp (customer-messaging-whatsapp.service.ts) with everything below it mocked: proves each
// existing skip (and the rule gate) stops a scheduled message before anything reaches WhatsApp.

vi.mock("../../customer-messaging/customer-messaging.repository", () => {
  class LogUnavailableError extends Error {}
  return {
    LogUnavailableError,
    customerMessagingRepository: {
      findClient: vi.fn(),
      isOrgActive: vi.fn(),
      listActiveSwitchRows: vi.fn(),
      findBookingOwner: vi.fn(),
      hasHomeworkerOwner: vi.fn(),
      hasRecentSent: vi.fn(),
      reserveSend: vi.fn(),
    },
  };
});
vi.mock("../auto-messages-gate.service", () => ({ autoMessagesGate: { ruleVerdict: vi.fn() } }));
vi.mock("../../sms/sms.repository", () => ({ smsRepository: { isBookingFullyPaid: vi.fn() } }));
vi.mock("../../sms/sms.service", () => ({
  normalisePhone: (raw: string | null | undefined) => {
    if (!raw) return null;
    const p = raw.replace(/[^\d+]/g, "");
    if (!p) return null;
    return p.startsWith("+") ? p : p.startsWith("0") ? `+44${p.slice(1)}` : `+44${p}`;
  },
  buildContextForClient: vi.fn(),
}));
vi.mock("../../whatsapp-templates/whatsapp-settings.service", () => ({ whatsappSettingsService: { getPurposeTemplates: vi.fn() } }));
vi.mock("../../conversation-integration/conversation-integration.service", () => ({ conversationIntegrationService: { resolveConfig: vi.fn() } }));
vi.mock("../../channels/channels.service", () => ({ channelsService: { listChannels: vi.fn(), channelHealth: vi.fn() } }));
vi.mock("../../usage/usage.service", () => ({ usageService: { recordSendsevenSend: vi.fn() } }));
vi.mock("../../whatsapp-templates/whatsapp-templates.repository", () => ({ whatsappTemplatesRepository: { send: vi.fn() } }));
vi.mock("../../organization/organization.repository", () => ({ organizationRepository: { findById: vi.fn() } }));
vi.mock("../../user/user.repository", () => ({ userRepository: { findById: vi.fn() } }));
vi.mock("../../whatsapp-templates/whatsapp-recipient.service", () => ({ relinkAfterPhoneSend: vi.fn() }));
vi.mock("../../contact-link/contact-link.service", () => ({ contactLinkService: {} }));
vi.mock("../../conversations/conversations.service", () => ({ conversationsService: {} }));

import { sendScheduledWhatsapp, type ScheduledDispatchInput, type ScheduledTemplate } from "../../customer-messaging/customer-messaging-whatsapp.service";
import { customerMessagingRepository as repo, LogUnavailableError } from "../../customer-messaging/customer-messaging.repository";
import { autoMessagesGate } from "../auto-messages-gate.service";
import { whatsappSettingsService } from "../../whatsapp-templates/whatsapp-settings.service";
import { conversationIntegrationService } from "../../conversation-integration/conversation-integration.service";
import { channelsService } from "../../channels/channels.service";
import { whatsappTemplatesRepository } from "../../whatsapp-templates/whatsapp-templates.repository";
import { organizationRepository } from "../../organization/organization.repository";

const input = (over: Partial<ScheduledDispatchInput> = {}): ScheduledDispatchInput => ({
  orgId: "o1",
  clientId: "c1",
  purpose: "quote_follow_up",
  context: { dedupeSince: new Date(0) },
  triggerSource: "cron.scheduled.quote_follow_up",
  ...over,
});

const template = (over: Partial<ScheduledTemplate> = {}): ScheduledTemplate => ({
  templateName: "quote_nudge",
  language: "en",
  channelId: "ch1",
  variables: { "1": { source: "client_first_name" }, "2": { source: "quote_link" } },
  values: { quoteUrl: "https://p/view-quote/tok", destination: "Rome" },
  dedupeKey: "quote_follow_up:q1",
  ...over,
});

const send = vi.mocked(whatsappTemplatesRepository.send);

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(autoMessagesGate.ruleVerdict).mockResolvedValue("on");
  vi.mocked(repo.findClient).mockResolvedValue({ id: "c1", orgId: "o1", firstName: "Ann", surename: "Lee", email: null, phoneNumber: "07700900123", smsOptIn: true, branchId: "b1", createdBy: "u1" });
  vi.mocked(repo.isOrgActive).mockResolvedValue(true);
  vi.mocked(repo.hasHomeworkerOwner).mockResolvedValue(false);
  vi.mocked(repo.hasRecentSent).mockResolvedValue(false);
  vi.mocked(repo.reserveSend).mockResolvedValue({ id: "res-1" });
  vi.mocked(conversationIntegrationService.resolveConfig).mockResolvedValue({ baseUrl: "http://x", token: "t" });
  vi.mocked(channelsService.listChannels).mockResolvedValue([{ id: "ch1", channel_type: "whatsapp", is_active: true, is_verified: true }]);
  send.mockResolvedValue({ success: true, message_id: "m1", external_id: null, conversation_id: "c", error: null, error_code: null, error_details: null });
  vi.mocked(organizationRepository.findById).mockResolvedValue({ name: "Tina Travel" } as never);
});

describe("sendScheduledWhatsapp: the happy path", () => {
  it("sends the rule's template, filled from the values, to the phone on file, with the per-subject dedupe key", async () => {
    const out = await sendScheduledWhatsapp(input(), template());
    expect(out).toEqual({ status: "sent", templateName: "quote_nudge", providerMessageId: "m1", reservationId: "res-1" });
    expect(send).toHaveBeenCalledTimes(1);
    expect(send).toHaveBeenCalledWith("quote_nudge", { whatsapp_id: "447700900123", channel_id: "ch1", language: "en", variable_values: { "1": "Ann", "2": "https://p/view-quote/tok" } });
    expect(vi.mocked(repo.reserveSend).mock.calls[0]![0].row).toMatchObject({ orgId: "o1", clientId: "c1", purpose: "quote_follow_up", channel: "whatsapp", dedupeKey: "quote_follow_up:q1" });
    // the purpose_templates settings are never consulted
    expect(whatsappSettingsService.getPurposeTemplates).not.toHaveBeenCalled();
  });
});

describe("sendScheduledWhatsapp: each gate sends nothing", () => {
  const expectNothingSent = () => expect(send).not.toHaveBeenCalled();

  it("the number was disconnected: skipped as needs_reconnect with zero provider calls", async () => {
    vi.mocked(channelsService.channelHealth).mockResolvedValue({
      has_errors: true,
      error_count: 1,
      integrations: [{ id: "ch1", name: "Main", channel_type: "whatsapp", integration_type: null, connection_status: "disconnected", last_error: "token_invalidated", last_error_at: null, email_address: null }],
    });
    expect(await sendScheduledWhatsapp(input(), template())).toEqual({ status: "skipped", reason: "needs_reconnect", templateName: "quote_nudge" });
    expectNothingSent();
  });

  it("a health report that cannot be read still sends", async () => {
    vi.mocked(channelsService.channelHealth).mockRejectedValue(new Error("down"));
    expect(await sendScheduledWhatsapp(input(), template())).toMatchObject({ status: "sent" });
    expect(send).toHaveBeenCalledTimes(1);
  });

  it("rule switched off", async () => {
    vi.mocked(autoMessagesGate.ruleVerdict).mockResolvedValue("off");
    expect(await sendScheduledWhatsapp(input(), template())).toEqual({ status: "skipped", reason: "switched_off" });
    expectNothingSent();
  });

  it("no rule at all: the legacy SMS-row fallback does NOT apply to these messages", async () => {
    vi.mocked(autoMessagesGate.ruleVerdict).mockResolvedValue("legacy");
    vi.mocked(repo.listActiveSwitchRows).mockResolvedValue([{ autoTrigger: "on_booking_create", category: "x", triggerDaysBefore: null }]);
    expect(await sendScheduledWhatsapp(input(), template())).toEqual({ status: "skipped", reason: "switched_off" });
    expect(repo.listActiveSwitchRows).not.toHaveBeenCalled();
    expectNothingSent();
  });

  it("agency suspended", async () => {
    vi.mocked(repo.isOrgActive).mockResolvedValue(false);
    expect(await sendScheduledWhatsapp(input(), template())).toMatchObject({ status: "skipped", reason: "org_suspended" });
    expectNothingSent();
  });

  it("client opted out (client_table.sms_opt_in = false)", async () => {
    vi.mocked(repo.findClient).mockResolvedValue({ id: "c1", orgId: "o1", firstName: "Ann", surename: "Lee", email: null, phoneNumber: "07700900123", smsOptIn: false, branchId: null, createdBy: null });
    expect(await sendScheduledWhatsapp(input(), template())).toMatchObject({ status: "skipped", reason: "opted_out" });
    expectNothingSent();
  });

  it("no phone number", async () => {
    vi.mocked(repo.findClient).mockResolvedValue({ id: "c1", orgId: "o1", firstName: "Ann", surename: "Lee", email: null, phoneNumber: "", smsOptIn: true, branchId: null, createdBy: null });
    expect(await sendScheduledWhatsapp(input(), template())).toMatchObject({ status: "skipped", reason: "no_phone" });
    expectNothingSent();
  });

  it("handled by a homeworker", async () => {
    vi.mocked(repo.hasHomeworkerOwner).mockResolvedValue(true);
    expect(await sendScheduledWhatsapp(input(), template())).toMatchObject({ status: "skipped", reason: "homeworker" });
    expectNothingSent();
  });

  it("deleted client (findClient hides soft-deleted rows)", async () => {
    vi.mocked(repo.findClient).mockResolvedValue(null);
    expect(await sendScheduledWhatsapp(input(), template())).toMatchObject({ status: "skipped", reason: "client_not_found" });
    expectNothingSent();
  });

  it("a client of another agency", async () => {
    vi.mocked(repo.findClient).mockResolvedValue({ id: "c1", orgId: "someone-else", firstName: "Ann", surename: "Lee", email: null, phoneNumber: "07700900123", smsOptIn: true, branchId: null, createdBy: null });
    expect(await sendScheduledWhatsapp(input(), template())).toMatchObject({ status: "skipped", reason: "client_not_found" });
    expectNothingSent();
  });

  it("already sent (the message log has it)", async () => {
    vi.mocked(repo.hasRecentSent).mockResolvedValue(true);
    expect(await sendScheduledWhatsapp(input(), template())).toMatchObject({ status: "skipped", reason: "duplicate" });
    expectNothingSent();
  });

  it("the log cannot be read: nothing is sent", async () => {
    vi.mocked(repo.hasRecentSent).mockRejectedValue(new LogUnavailableError());
    expect(await sendScheduledWhatsapp(input(), template())).toMatchObject({ status: "skipped", reason: "log_unavailable" });
    expectNothingSent();
  });

  it("no SendSeven workspace", async () => {
    vi.mocked(conversationIntegrationService.resolveConfig).mockResolvedValue(null);
    expect(await sendScheduledWhatsapp(input(), template())).toMatchObject({ status: "skipped", reason: "not_connected" });
    expectNothingSent();
  });

  it("the WhatsApp number is not connected", async () => {
    vi.mocked(channelsService.listChannels).mockResolvedValue([{ id: "ch1", channel_type: "whatsapp", is_active: true, is_verified: false }]);
    expect(await sendScheduledWhatsapp(input(), template())).toMatchObject({ status: "skipped", reason: "no_channel" });
    expectNothingSent();
  });

  it("WhatsApp rejects the template: skipped as send_failed, not sent", async () => {
    send.mockResolvedValue({ success: false, message_id: null, external_id: null, conversation_id: null, error: "bad", error_code: null, error_details: "bad" });
    expect(await sendScheduledWhatsapp(input(), template())).toMatchObject({ status: "skipped", reason: "send_failed" });
  });
});
