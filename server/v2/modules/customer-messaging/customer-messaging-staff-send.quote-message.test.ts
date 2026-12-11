import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("../neon-client/neon-client.repository", () => ({ neonClientRepository: { setPortalPin: vi.fn() } }));
vi.mock("../neon-client/neon-client.service", () => ({ neonClientService: { getNeonClientById: vi.fn() } }));
vi.mock("../organization/organization.repository", () => ({ organizationRepository: { findById: vi.fn() } }));
vi.mock("../portal/portal-auth", () => ({ MAGIC_LINK_TTL_MS: 48 * 3_600_000, STAFF_LINK_TTL_HOURS: 48 }));
vi.mock("../portal/portal-login-token.repository", () => ({
  portalLoginTokenRepository: { create: vi.fn(), retireStaffLinks: vi.fn(), countStaffLinksSince: vi.fn() },
}));
vi.mock("./customer-messaging.repository", () => ({ customerMessagingRepository: { countStaffSignInSince: vi.fn() } }));
vi.mock("../portal/portal-pin-reset-sender", () => ({ sendPinResetWhatsapp: vi.fn() }));
vi.mock("../quote-message/quote-message.service", () => ({ quoteMessageService: { getSendOptions: vi.fn(), orgIdForQuote: vi.fn() } }));
vi.mock("../quote-share/quote-share.service", () => ({ quoteShareService: { verifyAccess: vi.fn() } }));
vi.mock("../quote-share/quote-whatsapp.service", () => ({ quoteWhatsappService: { send: vi.fn() } }));
vi.mock("../sms/sms.repository", () => ({ smsRepository: { findTemplateByCategory: vi.fn() } }));
vi.mock("../sms/sms.service", () => ({
  buildContextForClient: vi.fn(),
  mergeTemplate: vi.fn(),
  buildPublicQuoteMessage: vi.fn(),
  isSmsConfigured: vi.fn(),
  normalisePhone: (raw: string | null | undefined) => (raw ? `+44${raw.replace(/\D/g, "").slice(-10)}` : null),
  resolveQuoteToken: vi.fn(),
  sendTrackedSms: vi.fn(),
}));
vi.mock("../user/user.repository", () => ({ userRepository: { findById: vi.fn() } }));
vi.mock("../whatsapp-templates/whatsapp-settings.service", () => ({ whatsappSettingsService: { getQuote: vi.fn(), getPinReset: vi.fn() } }));
vi.mock("../../utils/public-url", () => ({ getPublicBaseUrl: vi.fn() }));
vi.mock("./customer-messaging.service", () => ({ customerMessagingService: { recordOutcome: vi.fn() } }));

import { customerMessagingStaffSendService as svc } from "./customer-messaging-staff-send.service";
import { neonClientService } from "../neon-client/neon-client.service";
import { organizationRepository } from "../organization/organization.repository";
import { quoteMessageService } from "../quote-message/quote-message.service";
import { buildPublicQuoteMessage, isSmsConfigured, resolveQuoteToken, sendTrackedSms } from "../sms/sms.service";
import { userRepository } from "../user/user.repository";
import type { Scope } from "../../utils/scope";

const QUOTE = "11111111-1111-4111-8111-111111111111";
const scope: Scope = { orgId: "o1", branchId: null, orgRole: "agent", orgRoles: ["agent"], userId: "u1", branchType: null, ownsHomeworkerBranch: false };
let n = 0;

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(isSmsConfigured).mockReturnValue(true);
  vi.mocked(userRepository.findById).mockResolvedValue({ firstName: "Ann", lastName: "Agent", email: "a@x" } as never);
  vi.mocked(organizationRepository.findById).mockResolvedValue({ name: "Tina Travel" } as never);
  vi.mocked(quoteMessageService.orgIdForQuote).mockResolvedValue("o1");
  vi.mocked(resolveQuoteToken).mockResolvedValue({ id: QUOTE, token: "tok" });
  vi.mocked(buildPublicQuoteMessage).mockReturnValue({ text: "Hi Sam", quoteUrl: "https://app.example/view-quote/tok" });
  vi.mocked(sendTrackedSms).mockResolvedValue({ ok: true, providerMessageId: "sid" });
  vi.mocked(neonClientService.getNeonClientById).mockResolvedValue({ id: `cm${++n}`, firstName: "Sam", surename: "Lee", phoneNumber: "07700900123", smsOptIn: true } as never);
});

const sendSms = () => svc.send({ clientId: "x", purpose: "quote_link", channel: "sms", quoteId: QUOTE }, "u1", scope);

describe("quote link by SMS with the agency's quote message settings", () => {
  it("builds the built-in message when the agency has no saved settings", async () => {
    vi.mocked(quoteMessageService.getSendOptions).mockResolvedValue(null);
    await sendSms();
    expect(vi.mocked(buildPublicQuoteMessage).mock.calls[0]?.[0]).toEqual({ firstName: "Sam", token: "tok", companyName: "Tina Travel" });
  });

  it("passes the saved body, sign-off and details, and sends the built text", async () => {
    const options = { body: "Hi {{first_name}} {{quote_link}}", signOffName: "James", details: { destination: null, validUntil: "21 December 2026", shopPhone: null, agentName: "James" } };
    vi.mocked(quoteMessageService.getSendOptions).mockResolvedValue(options);
    await sendSms();
    expect(quoteMessageService.getSendOptions).toHaveBeenCalledWith("o1", "u1", QUOTE);
    expect(vi.mocked(buildPublicQuoteMessage).mock.calls[0]?.[0]).toMatchObject({ body: options.body, signOffName: "James", details: options.details });
    expect(vi.mocked(sendTrackedSms).mock.calls[0]?.[0]).toMatchObject({ body: "Hi Sam" });
  });

  it("uses the quote's own agency for the name and options, not the caller's", async () => {
    vi.mocked(quoteMessageService.orgIdForQuote).mockResolvedValue("o2");
    vi.mocked(quoteMessageService.getSendOptions).mockResolvedValue(null);
    await sendSms();
    expect(quoteMessageService.orgIdForQuote).toHaveBeenCalledWith(QUOTE, "o1");
    expect(organizationRepository.findById).toHaveBeenCalledWith("o2");
    expect(quoteMessageService.getSendOptions).toHaveBeenCalledWith("o2", "u1", QUOTE);
  });

  it("falls back to the caller's agency when the quote's agency is unknown", async () => {
    vi.mocked(quoteMessageService.orgIdForQuote).mockResolvedValue(null);
    vi.mocked(quoteMessageService.getSendOptions).mockResolvedValue(null);
    await sendSms();
    expect(organizationRepository.findById).toHaveBeenCalledWith("o1");
    expect(quoteMessageService.getSendOptions).toHaveBeenCalledWith("o1", "u1", QUOTE);
  });
});
