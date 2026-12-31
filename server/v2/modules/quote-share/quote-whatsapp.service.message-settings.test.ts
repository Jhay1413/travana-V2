import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("../whatsapp-templates/whatsapp-recipient.service", () => ({ resolveWhatsappRecipient: vi.fn() }));
vi.mock("./quote-share.service", () => ({ quoteShareService: { verifyAccess: vi.fn() } }));
vi.mock("../quote-message/quote-message.service", () => ({ quoteMessageService: { getSendOptions: vi.fn(), orgIdForQuote: vi.fn() } }));
vi.mock("../neon-client/neon-client.service", () => ({ neonClientService: { getNeonClientById: vi.fn() } }));
vi.mock("../contact-link/contact-link.service", () => ({ contactLinkService: { linkIfUnlinked: vi.fn() } }));
vi.mock("../channels/channels.service", () => ({ channelsService: { listChannels: vi.fn() } }));
vi.mock("../conversations/conversations.service", () => ({
  conversationsService: { checkExisting: vi.fn(), openOrCreate: vi.fn(), getById: vi.fn() },
}));
vi.mock("../messages/messages.service", () => ({ messagesService: { send: vi.fn(), afterStaffSend: vi.fn() } }));
vi.mock("../whatsapp-templates/whatsapp-settings.service", () => ({ whatsappSettingsService: { getQuote: vi.fn() } }));
vi.mock("../whatsapp-templates/whatsapp-templates.repository", () => ({ whatsappTemplatesRepository: { send: vi.fn() } }));
vi.mock("../user/user.repository", () => ({ userRepository: { findById: vi.fn() } }));
vi.mock("../organization/organization.repository", () => ({ organizationRepository: { findById: vi.fn() } }));
vi.mock("../../utils/sendseven", () => ({ isSendSevenConfigured: vi.fn() }));
vi.mock("../sms/sms.service", () => ({
  resolveQuoteToken: vi.fn(),
  buildPublicQuoteMessage: vi.fn(),
  normalisePhone: vi.fn((raw: string | null | undefined) => (raw ? "+" + String(raw).replace(/\D/g, "") : null)),
}));

import { quoteWhatsappService } from "./quote-whatsapp.service";
import { quoteMessageService } from "../quote-message/quote-message.service";
import { neonClientService } from "../neon-client/neon-client.service";
import { channelsService } from "../channels/channels.service";
import { conversationsService } from "../conversations/conversations.service";
import { messagesService } from "../messages/messages.service";
import { whatsappSettingsService } from "../whatsapp-templates/whatsapp-settings.service";
import { whatsappTemplatesRepository } from "../whatsapp-templates/whatsapp-templates.repository";
import { organizationRepository } from "../organization/organization.repository";
import { isSendSevenConfigured } from "../../utils/sendseven";
import { buildPublicQuoteMessage, resolveQuoteToken } from "../sms/sms.service";
import type { Scope } from "../../utils/scope";
import { resolveWhatsappRecipient } from "../whatsapp-templates/whatsapp-recipient.service";

const scope = { orgId: "o1", branchId: null, orgRole: "agent", orgRoles: ["agent"], userId: "u1", branchType: null, ownsHomeworkerBranch: false } as Scope;
const MSG = { text: "Hi Ann", quoteUrl: "https://x/view-quote/tok" };
const OPTIONS = {
  body: "Hi {{first_name}} {{quote_link}}",
  signOffName: "James",
  details: { destination: null, validUntil: "21 December 2026", shopPhone: null, agentName: "James" },
};
let seq = 0;
const send = () => quoteWhatsappService.send(`mq${++seq}`, "c1", "u1", scope);

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(quoteMessageService.orgIdForQuote).mockResolvedValue("o1");
  vi.mocked(neonClientService.getNeonClientById).mockResolvedValue({ id: "c1", firstName: "Ann", phoneNumber: "07123456789" } as never);
  vi.mocked(resolveQuoteToken).mockResolvedValue({ id: "q1", token: "tok" });
  vi.mocked(buildPublicQuoteMessage).mockReturnValue(MSG);
  vi.mocked(isSendSevenConfigured).mockReturnValue(true);
  vi.mocked(resolveWhatsappRecipient).mockResolvedValue({ contactId: "k1", replacesContactId: null });
  vi.mocked(channelsService.listChannels).mockResolvedValue([{ id: "ch1", channel_type: "whatsapp", is_active: true, is_verified: true }] as never);
  vi.mocked(messagesService.send).mockResolvedValue({ status: "sent" } as never);
  vi.mocked(organizationRepository.findById).mockResolvedValue({ name: "Tinas Travel" } as never);
  vi.mocked(whatsappSettingsService.getQuote).mockResolvedValue({ templateName: "quote_ready", templateLanguage: "en_GB", channelId: null, variables: { "1": { source: "quote_valid_until" } } });
});

const WINDOW_OPEN = { has_existing_open: true, existing_open_conversation_id: "conv1", window_status: { in_window: true } };
const WINDOW_CLOSED = { has_existing_open: true, existing_open_conversation_id: "conv1", window_status: { in_window: false } };

describe("quote WhatsApp send with the agency's quote message settings", () => {
  it("uses the QUOTE's agency (name and settings), not the caller's, when a platform admin sends another agency's quote", async () => {
    vi.mocked(quoteMessageService.orgIdForQuote).mockResolvedValue("o2");
    vi.mocked(organizationRepository.findById).mockImplementation(async (id: string) => ({ name: id === "o2" ? "Other Travel" : "Tinas Travel" }) as never);
    vi.mocked(quoteMessageService.getSendOptions).mockResolvedValue(OPTIONS);
    vi.mocked(conversationsService.checkExisting).mockResolvedValue(WINDOW_OPEN);
    await send();
    expect(quoteMessageService.orgIdForQuote).toHaveBeenCalledWith(expect.any(String), "o1");
    expect(quoteMessageService.getSendOptions).toHaveBeenCalledWith("o2", "u1", expect.any(String));
    expect(vi.mocked(buildPublicQuoteMessage).mock.calls[0]?.[0]).toMatchObject({ companyName: "Other Travel" });
  });

  it("builds the built-in message when there are no saved settings", async () => {
    vi.mocked(quoteMessageService.getSendOptions).mockResolvedValue(null);
    vi.mocked(conversationsService.checkExisting).mockResolvedValue(WINDOW_OPEN);
    await expect(send()).resolves.toMatchObject({ status: "sent" });
    const arg = vi.mocked(buildPublicQuoteMessage).mock.calls[0]?.[0];
    expect(arg).toEqual({ firstName: "Ann", token: "tok", companyName: "Tinas Travel" });
  });

  it("passes the saved body, sign-off and details to the builder, and sends that text inside the 24-hour window", async () => {
    vi.mocked(quoteMessageService.getSendOptions).mockResolvedValue(OPTIONS);
    vi.mocked(conversationsService.checkExisting).mockResolvedValue(WINDOW_OPEN);
    await send();
    expect(vi.mocked(buildPublicQuoteMessage).mock.calls[0]?.[0]).toMatchObject({ body: OPTIONS.body, signOffName: "James", details: OPTIONS.details });
    expect(messagesService.send).toHaveBeenCalledWith("o1", expect.objectContaining({ text: "Hi Ann", message_type: "text" }), "u1", expect.objectContaining({ type: "quote_link" }));
    expect(whatsappTemplatesRepository.send).not.toHaveBeenCalled();
  });

  it("keeps the 24-hour rule: a closed window still goes by the approved template, never the free text", async () => {
    vi.mocked(quoteMessageService.getSendOptions).mockResolvedValue(OPTIONS);
    vi.mocked(conversationsService.checkExisting).mockResolvedValue(WINDOW_CLOSED);
    vi.mocked(whatsappTemplatesRepository.send).mockResolvedValue({ success: true, message_id: "m", external_id: "e", conversation_id: "conv1", error: null, error_code: null, error_details: null });
    await expect(send()).resolves.toMatchObject({ status: "sent", viaTemplate: true });
    expect(messagesService.send).not.toHaveBeenCalled();
  });

  it("fills a quote_valid_until template variable with the formatted end date", async () => {
    vi.mocked(quoteMessageService.getSendOptions).mockResolvedValue(OPTIONS);
    vi.mocked(conversationsService.checkExisting).mockResolvedValue(WINDOW_CLOSED);
    vi.mocked(whatsappTemplatesRepository.send).mockResolvedValue({ success: true, message_id: "m", external_id: "e", conversation_id: "conv1", error: null, error_code: null, error_details: null });
    await send();
    expect(vi.mocked(whatsappTemplatesRepository.send).mock.calls[0]?.[1]).toMatchObject({ variable_values: { "1": "21 December 2026" } });
  });

  it("falls back to a plain placeholder date when the agency has no saved settings", async () => {
    vi.mocked(quoteMessageService.getSendOptions).mockResolvedValue(null);
    vi.mocked(conversationsService.checkExisting).mockResolvedValue(WINDOW_CLOSED);
    vi.mocked(whatsappTemplatesRepository.send).mockResolvedValue({ success: true, message_id: "m", external_id: "e", conversation_id: "conv1", error: null, error_code: null, error_details: null });
    await send();
    expect(vi.mocked(whatsappTemplatesRepository.send).mock.calls[0]?.[1]).toMatchObject({ variable_values: { "1": "the date on your quote" } });
  });
});
