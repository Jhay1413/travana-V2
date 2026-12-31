import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// How one balance reminder is counted: the real messages, usage and SMS services over stubbed repositories and fetch.
// Nothing is sent.
vi.mock("../whatsapp-templates/whatsapp-recipient.service", () => ({ resolveWhatsappRecipient: vi.fn() }));
vi.mock("../../utils/sendseven", () => ({ isSendSevenConfigured: vi.fn(() => true) }));
vi.mock("../../utils/public-url", () => ({ getPublicBaseUrl: () => "https://app.test" }));
vi.mock("../auto-messages/auto-messages.service", () => ({ autoMessagesService: { staffMessageWording: vi.fn() } }));
vi.mock("../balances/balances.service", () => ({ balancesService: { stillToPayForMessage: vi.fn() } }));
vi.mock("../channels/channels.service", () => ({ channelsService: { listChannels: vi.fn(), getChannelTypeCached: vi.fn() } }));
vi.mock("../contact-link/contact-link.service", () => ({ contactLinkService: { } }));
vi.mock("../conversations/conversations.service", () => ({ conversationsService: { checkExisting: vi.fn(), autoAssignReplier: vi.fn() } }));
vi.mock("../conversations/conversations.repository", () => ({ conversationsRepository: { getById: vi.fn() } }));
vi.mock("../messages/messages.repository", () => ({ messagesRepository: { send: vi.fn() } }));
vi.mock("../messages/inbox-note-author.repository", () => ({ inboxNoteAuthorRepository: {} }));
vi.mock("../user/user.repository", () => ({ userRepository: { findById: vi.fn() } }));
vi.mock("../neon-client/neon-client.service", () => ({ neonClientService: { getNeonClientById: vi.fn() } }));
vi.mock("../sms/sms.repository", () => ({ smsRepository: { createMessage: vi.fn() } }));
vi.mock("../platform-admin/platform-admin-credits.repository", () => ({
  platformAdminCreditsRepository: { consumeOneCredit: vi.fn(), attachMessageToCharge: vi.fn() },
  startOfMonthUtc: vi.fn(() => "2026-12-01"),
}));
vi.mock("../usage/usage.repository", () => ({ usageRepository: { consumeSendsevenMessage: vi.fn() } }));
vi.mock("../usage/usage-allowance.service", () => ({ usageAllowanceService: { getTextAllowance: vi.fn(async () => ({ allowance: 100 })) } }));
vi.mock("../usage/usage-event.repository", () => ({ usageEventRepository: { insert: vi.fn(), deleteByDedupeKeys: vi.fn() } }));
vi.mock("../../realtime/realtime.service", () => ({ realtimeService: { publish: vi.fn() } }));
vi.mock("../sendseven-webhook/sendseven-webhook.service", () => ({ sendsevenWebhookService: { pauseAiForStaffReply: vi.fn() } }));
vi.mock("../whatsapp-templates/whatsapp-delivery.service", () => ({
  isWindowClosed: vi.fn(() => false),
  isWindowMessage: vi.fn((m: string) => m === "window closed"),
  isWindowRejection: vi.fn(() => false),
  pickWhatsappChannel: vi.fn(() => ({ id: "ch1" })),
  resolveVariableValues: vi.fn(() => ({})),
  sendTemplate: vi.fn(),
}));
vi.mock("./customer-messaging.service", () => ({ customerMessagingService: { recordOutcome: vi.fn() } }));

import { customerMessagingBalanceSendService as svc } from "./customer-messaging-balance-send.service";
import { autoMessagesService } from "../auto-messages/auto-messages.service";
import { conversationsService } from "../conversations/conversations.service";
import { messagesRepository } from "../messages/messages.repository";
import { neonClientService } from "../neon-client/neon-client.service";
import { platformAdminCreditsRepository } from "../platform-admin/platform-admin-credits.repository";
import { smsRepository } from "../sms/sms.repository";
import { usageEventRepository } from "../usage/usage-event.repository";
import { usageRepository } from "../usage/usage.repository";
import { sendTemplate } from "../whatsapp-templates/whatsapp-delivery.service";
import { resolveWhatsappRecipient } from "../whatsapp-templates/whatsapp-recipient.service";

const scope = { orgId: "o1", branchId: null, orgRole: "org_admin", orgRoles: ["org_admin"], userId: "u1" } as never;
const facts = {
  firstName: "Ann", destination: "Crete", bookingReference: "HAY-1", departureDate: "1 March 2027",
  balanceDueDate: "23 November 2026", balanceAmount: "£750", agencyName: "Agency", shopPhone: "0123",
};
const send = () => svc.send({ scope, purpose: "balance_chase_1", clientId: "c1", facts, allowHandOver: true });
const events = () => vi.mocked(usageEventRepository.insert).mock.calls.map((c) => c[0].metric);

beforeEach(() => {
  vi.clearAllMocks();
  vi.spyOn(console, "warn").mockImplementation(() => undefined);
  vi.stubEnv("CONNEXA_EMAIL", "e2e@example.invalid");
  vi.stubEnv("CONNEXA_PASSWORD", "not-a-real-password");
  vi.stubGlobal("fetch", vi.fn(async (url: string) => ({
    ok: true,
    status: 200,
    json: async () => (String(url).endsWith("/api/issue-token")
      ? { access_token: "tok", expires_in: 3600 }
      : { response: { status: "accepted", data: { uuid: "msg-1" } } }),
  })));
  vi.mocked(neonClientService.getNeonClientById).mockResolvedValue({ id: "c1", firstName: "Ann", phoneNumber: "07700900123", smsOptIn: true } as never);
  vi.mocked(autoMessagesService.staffMessageWording).mockResolvedValue({ template: { name: "bal", channelId: "ch1", language: "en_GB", variables: {} }, smsBody: null });
  vi.mocked(resolveWhatsappRecipient).mockResolvedValue({ contactId: "ct1", replacesContactId: null });
  vi.mocked(conversationsService.checkExisting).mockResolvedValue({ has_existing_open: true, existing_open_conversation_id: "cv1" } as never);
  vi.mocked(sendTemplate).mockResolvedValue({ success: true, conversation_id: "cv1" } as never);
  vi.mocked(platformAdminCreditsRepository.consumeOneCredit).mockResolvedValue({ enabled: false } as never);
  vi.mocked(smsRepository.createMessage).mockResolvedValue({ id: "row-1" } as never);
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe("usage of one balance reminder", () => {
  it("a window-closed reply followed by the template counts one WhatsApp message", async () => {
    vi.mocked(messagesRepository.send).mockResolvedValue({ id: "m1", conversation_id: "cv1", status: "failed", error_message: "window closed" } as never);
    await expect(send()).resolves.toMatchObject({ status: "sent", channel: "whatsapp" });
    await vi.waitFor(() => expect(usageRepository.consumeSendsevenMessage).toHaveBeenCalledTimes(2));
    await vi.waitFor(() => expect(events()).toEqual(["whatsapp"]));
  });

  it("a failed WhatsApp followed by a text counts the text only", async () => {
    vi.mocked(messagesRepository.send).mockResolvedValue({ id: "m1", conversation_id: "cv1", status: "failed", error_message: "blocked" } as never);
    await expect(send()).resolves.toMatchObject({ status: "sent", channel: "sms" });
    await vi.waitFor(() => expect(usageRepository.consumeSendsevenMessage).toHaveBeenCalledTimes(1));
    expect(sendTemplate).not.toHaveBeenCalled();
    expect(events()).toEqual(["sms"]);
  });
});
