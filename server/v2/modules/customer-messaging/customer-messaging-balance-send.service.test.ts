import { beforeEach, describe, expect, it, vi } from "vitest";

// SendSeven and SMS are stubbed: this test never sends anything.
vi.mock("../whatsapp-templates/whatsapp-recipient.service", () => ({ resolveWhatsappRecipient: vi.fn() }));
vi.mock("../../utils/sendseven", () => ({ isSendSevenConfigured: vi.fn(() => true) }));
vi.mock("../auto-messages/auto-messages.service", () => ({ autoMessagesService: { staffMessageWording: vi.fn() } }));
vi.mock("../channels/channels.service", () => ({ channelsService: { listChannels: vi.fn() } }));
vi.mock("../contact-link/contact-link.service", () => ({ contactLinkService: { } }));
vi.mock("../conversations/conversations.service", () => ({ conversationsService: { checkExisting: vi.fn() } }));
vi.mock("../messages/messages.service", () => ({ messagesService: { send: vi.fn(), afterStaffSend: vi.fn() } }));
vi.mock("../neon-client/neon-client.service", () => ({ neonClientService: { getNeonClientById: vi.fn() } }));
vi.mock("../sms/sms.service", () => ({
  isSmsConfigured: vi.fn(),
  mergeTemplate: (body: string, ctx: Record<string, string>) => body.replace(/\{\{(\w+)\}\}/g, (_m, k: string) => ctx[k] ?? ""),
  normalisePhone: (p: string | null) => (p ? `+44${p.replace(/^0/, "")}` : null),
  sendTrackedSms: vi.fn(),
}));
vi.mock("../whatsapp-templates/whatsapp-delivery.service", () => ({
  isWindowClosed: vi.fn(),
  isWindowMessage: vi.fn(() => false),
  isWindowRejection: vi.fn(() => false),
  pickWhatsappChannel: vi.fn(),
  linkClientToConversationContact: vi.fn(),
  resolveVariableValues: vi.fn(),
  sendTemplate: vi.fn(),
}));
vi.mock("./customer-messaging.service", () => ({ customerMessagingService: { recordOutcome: vi.fn() } }));

import { customerMessagingBalanceSendService as svc, DEFAULT_BALANCE_TEXT } from "./customer-messaging-balance-send.service";
import { autoMessagesService } from "../auto-messages/auto-messages.service";
import { channelsService } from "../channels/channels.service";
import { conversationsService } from "../conversations/conversations.service";
import { messagesService } from "../messages/messages.service";
import { neonClientService } from "../neon-client/neon-client.service";
import { isSmsConfigured, sendTrackedSms } from "../sms/sms.service";
import { isWindowClosed, pickWhatsappChannel, linkClientToConversationContact, resolveVariableValues, sendTemplate } from "../whatsapp-templates/whatsapp-delivery.service";
import { customerMessagingService } from "./customer-messaging.service";
import { isSendSevenConfigured } from "../../utils/sendseven";
import { resolveWhatsappRecipient } from "../whatsapp-templates/whatsapp-recipient.service";

const scope = { orgId: "o1", branchId: null, orgRole: "org_admin", orgRoles: ["org_admin"], userId: "u1" } as never;
const facts = {
  firstName: "Ann", destination: "Crete", bookingReference: "HAY-1", departureDate: "1 March 2027",
  balanceDueDate: "23 November 2026", balanceAmount: "£750", agencyName: "Agency", shopPhone: "0123",
};
const input = (over: Record<string, unknown> = {}) => ({ scope, purpose: "balance_chase_1" as const, clientId: "c1", facts, allowHandOver: true, ...over });

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(isSendSevenConfigured).mockReturnValue(true);
  vi.mocked(neonClientService.getNeonClientById).mockResolvedValue({ id: "c1", firstName: "Ann", phoneNumber: "07700900123", smsOptIn: true } as never);
  vi.mocked(autoMessagesService.staffMessageWording).mockResolvedValue({ template: null, smsBody: null });
  vi.mocked(channelsService.listChannels).mockResolvedValue([] as never);
  vi.mocked(pickWhatsappChannel).mockReturnValue({ id: "ch1" } as never);
  vi.mocked(resolveWhatsappRecipient).mockResolvedValue({ contactId: "ct1", replacesContactId: null });
  vi.mocked(conversationsService.checkExisting).mockResolvedValue({ has_existing_open: true, existing_open_conversation_id: "cv1" } as never);
  vi.mocked(isWindowClosed).mockReturnValue(false);
  vi.mocked(messagesService.send).mockResolvedValue({ status: "sent" } as never);
  vi.mocked(isSmsConfigured).mockReturnValue(false);
  vi.mocked(sendTrackedSms).mockResolvedValue({ ok: true, providerMessageId: "m" } as never);
  vi.mocked(resolveVariableValues).mockResolvedValue({ "1": "x" });
  vi.mocked(sendTemplate).mockResolvedValue({ success: true, conversation_id: "cv1" } as never);
});

describe("usage detail", () => {
  const detail = { type: "balance_reminder", channelType: "whatsapp" };

  it("a plain-text reminder is recorded against the staff member", async () => {
    await svc.send(input());
    expect(messagesService.send).toHaveBeenCalledWith("o1", expect.anything(), "u1", expect.objectContaining(detail));
  });

  it("a template reminder is recorded against the staff member", async () => {
    vi.mocked(isWindowClosed).mockReturnValue(true);
    vi.mocked(autoMessagesService.staffMessageWording).mockResolvedValue({ template: { name: "bal_1", channelId: "ch1", language: "en_GB", variables: {} }, smsBody: null });
    await svc.send(input());
    expect(messagesService.afterStaffSend).toHaveBeenCalledWith("o1", "cv1", "u1", expect.objectContaining({ ...detail, channelId: "ch1" }));
  });
});

describe("channel order: WhatsApp, then SMS, then a wa.me hand-over (single sends only)", () => {
  it("inside the 24-hour window it sends plain text with the amount and date filled in", async () => {
    const out = await svc.send(input());
    expect(out).toEqual({ status: "sent", channel: "whatsapp" });
    const body = vi.mocked(messagesService.send).mock.calls[0]?.[1] as { text: string };
    expect(body.text).toContain("£750");
    expect(body.text).toContain("23 November 2026");
    expect(sendTemplate).not.toHaveBeenCalled();
    expect(customerMessagingService.recordOutcome).toHaveBeenCalledWith(expect.objectContaining({ purpose: "balance_chase_1", channel: "whatsapp", triggerSource: "staff", outcome: { status: "sent" } }));
  });

  it("with the window closed it sends the agency's approved template with the amount variable", async () => {
    vi.mocked(isWindowClosed).mockReturnValue(true);
    vi.mocked(autoMessagesService.staffMessageWording).mockResolvedValue({ template: { name: "bal_1", channelId: "ch1", language: "en_GB", variables: { "1": { source: "balance_amount" } } }, smsBody: null });
    const out = await svc.send(input());
    expect(out).toEqual({ status: "sent", channel: "whatsapp" });
    expect(messagesService.send).not.toHaveBeenCalled();
    expect(vi.mocked(resolveVariableValues).mock.calls[0]?.[1]).toMatchObject({ balanceAmount: "£750", balanceDueDate: "23 November 2026" });
  });

  it("WhatsApp unavailable and SMS set up: it goes by SMS with the agency's own wording", async () => {
    vi.mocked(isSendSevenConfigured).mockReturnValue(false);
    vi.mocked(isSmsConfigured).mockReturnValue(true);
    vi.mocked(autoMessagesService.staffMessageWording).mockResolvedValue({ template: null, smsBody: "Hi {{first_name}}, please pay {{balance_amount}}" });
    const out = await svc.send(input());
    expect(out).toEqual({ status: "sent", channel: "sms" });
    expect(vi.mocked(sendTrackedSms).mock.calls[0]?.[0]).toMatchObject({ body: "Hi Ann, please pay £750", phone: "+447700900123", usageType: "balance_reminder", userId: "u1" });
  });

  it("neither channel works: a single send hands over a wa.me link (counts as sent)", async () => {
    vi.mocked(isSendSevenConfigured).mockReturnValue(false);
    const out = await svc.send(input());
    expect(out).toMatchObject({ status: "fallback", channel: "whatsapp" });
    if (out.status === "fallback") {
      expect(out.waLink.startsWith("https://wa.me/447700900123?text=")).toBe(true);
      expect(out.text).toContain("£750");
    }
    expect(customerMessagingService.recordOutcome).toHaveBeenCalledWith(expect.objectContaining({ outcome: { status: "skipped", reason: "staff_fallback" } }));
  });

  it("a bulk send never hands over: it is reported not sent with the reason", async () => {
    vi.mocked(isSendSevenConfigured).mockReturnValue(false);
    const out = await svc.send(input({ allowHandOver: false }));
    expect(out).toMatchObject({ status: "not_sent", reason: "not_configured" });
  });

  it("the built-in wording carries every balance detail", () => {
    for (const text of Object.values(DEFAULT_BALANCE_TEXT)) expect(text).toContain("{{balance_amount}}");
  });
});

describe("never messages people who must not be messaged", () => {
  it("an opted-out customer gets nothing on any channel, not even a hand-over", async () => {
    vi.mocked(neonClientService.getNeonClientById).mockResolvedValue({ id: "c1", firstName: "Ann", phoneNumber: "07700900123", smsOptIn: false } as never);
    const out = await svc.send(input());
    expect(out).toMatchObject({ status: "not_sent", reason: "opted_out" });
    expect(messagesService.send).not.toHaveBeenCalled();
    expect(sendTrackedSms).not.toHaveBeenCalled();
  });

  it("no phone number: not sent", async () => {
    vi.mocked(neonClientService.getNeonClientById).mockResolvedValue({ id: "c1", firstName: "Ann", phoneNumber: "", smsOptIn: true } as never);
    expect(await svc.send(input())).toMatchObject({ status: "not_sent", reason: "no_phone" });
  });

  it("a homeworker skips SendSeven and is handed the wa.me link", async () => {
    const hw = { orgId: "o1", branchId: "b", orgRole: "homeworker", orgRoles: ["homeworker"], userId: "u2" } as never;
    const out = await svc.send(input({ scope: hw }));
    expect(out.status).toBe("fallback");
    expect(channelsService.listChannels).not.toHaveBeenCalled();
  });

  it("a staff choice of SMS never moves to WhatsApp", async () => {
    const out = await svc.send(input({ channel: "sms" }));
    expect(out).toMatchObject({ status: "not_sent", channel: "sms" });
    expect(messagesService.send).not.toHaveBeenCalled();
  });
});

describe("linked contact is not the profile number", () => {
  const template = { name: "bal_1", channelId: "ch1", language: "en_GB", variables: {} };
  beforeEach(() => {
    vi.mocked(resolveWhatsappRecipient).mockResolvedValue({ contactId: null, replacesContactId: "ct1" });
  });

  it("sends the template to the profile number and re-links the client", async () => {
    vi.mocked(autoMessagesService.staffMessageWording).mockResolvedValue({ template, smsBody: null });
    expect(await svc.send(input())).toEqual({ status: "sent", channel: "whatsapp" });
    expect(resolveWhatsappRecipient).toHaveBeenCalledWith({ orgId: "o1", clientId: "c1", profilePhone: "+447700900123" });
    expect(sendTemplate).toHaveBeenCalledWith(expect.objectContaining({ recipient: { whatsapp_id: "447700900123" } }));
    expect(conversationsService.checkExisting).not.toHaveBeenCalled();
    expect(linkClientToConversationContact).toHaveBeenCalledWith("cv1", "c1", scope);
  });

  it("no template: hands over on the profile number, and nothing is re-linked", async () => {
    const out = await svc.send(input());
    expect(out).toMatchObject({ status: "fallback" });
    if (out.status === "fallback") expect(out.waLink.startsWith("https://wa.me/447700900123?")).toBe(true);
    expect(messagesService.send).not.toHaveBeenCalled();
    expect(linkClientToConversationContact).not.toHaveBeenCalled();
  });
});
