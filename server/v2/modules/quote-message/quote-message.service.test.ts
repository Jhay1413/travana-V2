import { describe, it, expect, vi, beforeEach } from "vitest";
import { AppError } from "../../utils/error-handler";
import type { Scope } from "../../utils/scope";

vi.mock("./quote-message.repository", () => ({
  quoteMessageRepository: { findByOrg: vi.fn(), upsert: vi.fn(), findDestination: vi.fn(), findOrgIdByQuote: vi.fn() },
}));
vi.mock("../neon-client/neon-client.service", () => ({ neonClientService: { getNeonClientById: vi.fn() } }));
vi.mock("../organization/organization.repository", () => ({ organizationRepository: { findById: vi.fn() } }));
vi.mock("../quote-share/quote-share.service", () => ({ quoteShareService: { verifyAccess: vi.fn() } }));
vi.mock("../user/user.repository", () => ({ userRepository: { findById: vi.fn() } }));
vi.mock("../whatsapp-templates/whatsapp-settings.service", () => ({ whatsappSettingsService: { getQuote: vi.fn() } }));
vi.mock("../whatsapp-templates/whatsapp-templates.service", () => ({ whatsappTemplatesService: { list: vi.fn() } }));
vi.mock("../usage/usage.service", () => ({ usageService: { recordUsage: vi.fn() } }));
vi.mock("../sms/sms.service", async () => {
  const actual = await vi.importActual<typeof import("../sms/sms.service")>("../sms/sms.service").catch(() => null);
  return {
    buildPublicQuoteMessage: actual?.buildPublicQuoteMessage ?? vi.fn(),
    resolveQuoteToken: vi.fn(),
    normalisePhone: (raw: string | null | undefined) => (raw ? "+44" + String(raw).replace(/\D/g, "").replace(/^0/, "") : null),
    isSmsConfigured: vi.fn(),
    sendSms: vi.fn(),
  };
});

import { quoteMessageService, shopPhoneOf } from "./quote-message.service";
import { quoteMessageRepository } from "./quote-message.repository";
import { neonClientService } from "../neon-client/neon-client.service";
import { organizationRepository } from "../organization/organization.repository";
import { quoteShareService } from "../quote-share/quote-share.service";
import { userRepository } from "../user/user.repository";
import { usageService } from "../usage/usage.service";
import { whatsappSettingsService } from "../whatsapp-templates/whatsapp-settings.service";
import { whatsappTemplatesService } from "../whatsapp-templates/whatsapp-templates.service";
import { isSmsConfigured, resolveQuoteToken, sendSms } from "../sms/sms.service";
import { DEFAULT_QUOTE_MESSAGE_BODY } from "./quote-message.types";

const scope = { orgId: "o1", userId: "u1", orgRole: "org_admin", orgRoles: ["org_admin"] } as unknown as Scope;
const NO_TEMPLATE = { templateName: null, templateLanguage: null, channelId: null, variables: {} };
const USER = { id: "u1", name: "James Hay", firstName: "James", lastName: "Hay", phoneNumber: "07123 456789", email: "j@x.test" };

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(whatsappSettingsService.getQuote).mockResolvedValue(NO_TEMPLATE);
  vi.mocked(organizationRepository.findById).mockResolvedValue({ id: "o1", name: "Tinas Travel", settings: { profile: { phone: "0191 594 7999" } } } as never);
  vi.mocked(userRepository.findById).mockResolvedValue(USER as never);
});

describe("get", () => {
  it("answers the built-in message and 7 days when the agency has no row", async () => {
    vi.mocked(quoteMessageRepository.findByOrg).mockResolvedValue(null);
    expect(await quoteMessageService.get("o1")).toEqual({
      body: DEFAULT_QUOTE_MESSAGE_BODY, isDefault: true, signOffWithAgentName: false, linkDays: 7, whatsappTemplate: null,
    });
  });
  it("answers the saved settings and the quote template's status", async () => {
    vi.mocked(quoteMessageRepository.findByOrg).mockResolvedValue({ body: "Hi {{first_name}} {{quote_link}}", signOffAgent: true, linkDays: 14 });
    vi.mocked(whatsappSettingsService.getQuote).mockResolvedValue({ ...NO_TEMPLATE, templateName: "quote_v1", channelId: "ch1" });
    vi.mocked(whatsappTemplatesService.list).mockResolvedValue({ templates: [{ name: "quote_v1", status: "APPROVED" }], total: 1 });
    const out = await quoteMessageService.get("o1");
    expect(out).toMatchObject({ body: "Hi {{first_name}} {{quote_link}}", isDefault: false, signOffWithAgentName: true, linkDays: 14 });
    expect(out.whatsappTemplate).toEqual({ name: "quote_v1", status: "approved" });
  });
  it("leaves the template out when SendSeven cannot be read", async () => {
    vi.mocked(quoteMessageRepository.findByOrg).mockResolvedValue(null);
    vi.mocked(whatsappSettingsService.getQuote).mockResolvedValue({ ...NO_TEMPLATE, templateName: "quote_v1" });
    vi.mocked(whatsappTemplatesService.list).mockRejectedValue(new Error("down"));
    expect((await quoteMessageService.get("o1")).whatsappTemplate).toBeNull();
  });
});

describe("save", () => {
  it("stores the built-in wording as no custom body", async () => {
    vi.mocked(quoteMessageRepository.findByOrg).mockResolvedValue({ body: null, signOffAgent: false, linkDays: 7 });
    await quoteMessageService.save("o1", { body: DEFAULT_QUOTE_MESSAGE_BODY, signOffWithAgentName: false, linkDays: 7 }, "u1");
    expect(quoteMessageRepository.upsert).toHaveBeenCalledWith("o1", { body: null, signOffAgent: false, linkDays: 7 }, "u1");
  });
  it("stores a custom body", async () => {
    vi.mocked(quoteMessageRepository.findByOrg).mockResolvedValue(null);
    await quoteMessageService.save("o1", { body: "Hello {{quote_link}}", signOffWithAgentName: true, linkDays: 30 }, "u1");
    expect(quoteMessageRepository.upsert).toHaveBeenCalledWith("o1", { body: "Hello {{quote_link}}", signOffAgent: true, linkDays: 30 }, "u1");
  });
});

describe("getSendOptions", () => {
  it("is null with no settings row, so the send is exactly as today", async () => {
    vi.mocked(quoteMessageRepository.findByOrg).mockResolvedValue(null);
    expect(await quoteMessageService.getSendOptions("o1", "u1", "q1")).toBeNull();
    expect(userRepository.findById).not.toHaveBeenCalled();
  });
  it("is null when the settings cannot be read, so a person's Send still goes out as today", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    vi.mocked(quoteMessageRepository.findByOrg).mockRejectedValue(new Error("connection lost"));
    expect(await quoteMessageService.getSendOptions("o1", "u1", "q1")).toBeNull();
  });
  it("signs off with the agent's first name only when the switch is on", async () => {
    vi.mocked(quoteMessageRepository.findByOrg).mockResolvedValue({ body: null, signOffAgent: true, linkDays: 7 });
    expect((await quoteMessageService.getSendOptions("o1", "u1", "q1"))?.signOffName).toBe("James");
    vi.mocked(quoteMessageRepository.findByOrg).mockResolvedValue({ body: null, signOffAgent: false, linkDays: 7 });
    expect((await quoteMessageService.getSendOptions("o1", "u1", "q1"))?.signOffName).toBeNull();
  });
  it("works out the end date from the days and the shop phone from the agency profile", async () => {
    vi.mocked(quoteMessageRepository.findByOrg).mockResolvedValue({ body: null, signOffAgent: false, linkDays: 10 });
    const out = await quoteMessageService.getSendOptions("o1", "u1", "q1", new Date("2026-12-10T12:00:00Z"));
    expect(out?.details.validUntil).toBe("20 December 2026");
    expect(out?.details.shopPhone).toBe("0191 594 7999");
  });
  it("looks up the destination only when the body uses it", async () => {
    vi.mocked(quoteMessageRepository.findByOrg).mockResolvedValue({ body: "Your {{destination}} quote {{quote_link}}", signOffAgent: false, linkDays: 7 });
    vi.mocked(quoteMessageRepository.findDestination).mockResolvedValue("Tenerife");
    expect((await quoteMessageService.getSendOptions("o1", "u1", "q1"))?.details.destination).toBe("Tenerife");
    vi.mocked(quoteMessageRepository.findDestination).mockClear();
    vi.mocked(quoteMessageRepository.findByOrg).mockResolvedValue({ body: null, signOffAgent: false, linkDays: 7 });
    await quoteMessageService.getSendOptions("o1", "u1", "q1");
    expect(quoteMessageRepository.findDestination).not.toHaveBeenCalled();
  });
});

describe("shopPhoneOf", () => {
  it("reads settings.profile.phone safely", () => {
    expect(shopPhoneOf({ profile: { phone: " 0191 " } })).toBe("0191");
    expect(shopPhoneOf(null)).toBeNull();
    expect(shopPhoneOf({ profile: { phone: 5 } })).toBeNull();
    expect(shopPhoneOf({})).toBeNull();
  });
});

describe("render", () => {
  it("checks access to the quote, then answers the text and link without sending", async () => {
    vi.mocked(neonClientService.getNeonClientById).mockResolvedValue({ id: "c1", firstName: "Ann" } as never);
    vi.mocked(resolveQuoteToken).mockResolvedValue({ id: "q1", token: "tok" });
    vi.mocked(quoteMessageRepository.findByOrg).mockResolvedValue(null);
    const out = await quoteMessageService.render("o1", "u1", scope, "q1", "c1");
    expect(quoteShareService.verifyAccess).toHaveBeenCalledWith("q1", "u1", scope);
    expect(out.text).toMatch(/^Hi Ann, your quote is ready - tap to view it: .*\/view-quote\/tok - Tinas Travel$/);
    expect(out.quoteUrl).toMatch(/\/view-quote\/tok$/);
    expect(sendSms).not.toHaveBeenCalled();
  });
  it("renders with the QUOTE's agency, not the caller's, for a platform admin", async () => {
    vi.mocked(neonClientService.getNeonClientById).mockResolvedValue({ id: "c1", firstName: "Ann" } as never);
    vi.mocked(resolveQuoteToken).mockResolvedValue({ id: "q1", token: "tok" });
    vi.mocked(quoteMessageRepository.findOrgIdByQuote).mockResolvedValue("o2");
    vi.mocked(quoteMessageRepository.findByOrg).mockResolvedValue(null);
    vi.mocked(organizationRepository.findById).mockImplementation(async (id: string) => ({ name: id === "o2" ? "Other Travel" : "Tinas Travel" }) as never);
    const out = await quoteMessageService.render("o1", "u1", scope, "q1", "c1");
    expect(out.text).toContain("Other Travel");
    expect(organizationRepository.findById).toHaveBeenCalledWith("o2");
  });
  it("orgIdForQuote falls back to the caller's agency when the owner cannot be found or read", async () => {
    vi.mocked(quoteMessageRepository.findOrgIdByQuote).mockResolvedValueOnce(null);
    expect(await quoteMessageService.orgIdForQuote("q1", "o1")).toBe("o1");
    vi.mocked(quoteMessageRepository.findOrgIdByQuote).mockRejectedValueOnce(new Error("down"));
    expect(await quoteMessageService.orgIdForQuote("q1", "o1")).toBe("o1");
  });
  it("refuses when the caller cannot work the quote", async () => {
    vi.mocked(quoteShareService.verifyAccess).mockRejectedValue(new AppError("Quote not found", 404));
    await expect(quoteMessageService.render("o1", "u1", scope, "q1", "c1")).rejects.toMatchObject({ statusCode: 404 });
    expect(neonClientService.getNeonClientById).not.toHaveBeenCalled();
  });
});

describe("testSend", () => {
  beforeEach(() => {
    vi.mocked(isSmsConfigured).mockReturnValue(true);
    vi.mocked(quoteMessageRepository.findByOrg).mockResolvedValue({ body: null, signOffAgent: true, linkDays: 7 });
    vi.mocked(sendSms).mockResolvedValue({ sid: "s1", status: "accepted" });
  });

  it("sends only to the caller's own saved number, with the saved sign-off", async () => {
    const out = await quoteMessageService.testSend("o-a", "u-a");
    expect(userRepository.findById).toHaveBeenCalledWith("u-a");
    expect(sendSms).toHaveBeenCalledTimes(1);
    const arg = vi.mocked(sendSms).mock.calls[0]?.[0];
    expect(arg?.to).toBe("+447123456789");
    expect(arg?.body).toMatch(/^Test: Hi James, your quote is ready/);
    expect(arg?.body).toMatch(/ - James, Tinas Travel$/);
    expect(out).toMatchObject({ status: "sent", channel: "sms" });
    expect(out.message).toContain("6789");
  });

  it("counts a sent test as a test text by the caller, and nothing when it fails", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    vi.mocked(sendSms).mockRejectedValueOnce(new Error("provider down"));
    await quoteMessageService.testSend("o-u", "u-u");
    expect(usageService.recordUsage).not.toHaveBeenCalled();
    await quoteMessageService.testSend("o-u", "u-u");
    expect(usageService.recordUsage).toHaveBeenCalledTimes(1);
    expect(usageService.recordUsage).toHaveBeenCalledWith({ orgId: "o-u", metric: "sms", type: "test", source: "manual", userId: "u-u", channel: "sms" });
  });

  it("takes no recipient parameter at all", () => {
    expect(quoteMessageService.testSend.length).toBe(2);
  });

  it("answers not_sent with a plain sentence when the user has no number, and sends nothing", async () => {
    vi.mocked(userRepository.findById).mockResolvedValue({ ...USER, phoneNumber: "" } as never);
    const out = await quoteMessageService.testSend("o-b", "u-b");
    expect(out.status).toBe("not_sent");
    expect(out.message).toBe("There is no mobile number saved on your profile. Add it to your profile, then send the test again.");
    expect(sendSms).not.toHaveBeenCalled();
  });

  it("answers not_sent when text messages are not set up", async () => {
    vi.mocked(isSmsConfigured).mockReturnValue(false);
    expect((await quoteMessageService.testSend("o-c", "u-c")).status).toBe("not_sent");
    expect(sendSms).not.toHaveBeenCalled();
  });

  it("answers not_sent when the provider fails, and does not arm the guard", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    vi.mocked(sendSms).mockRejectedValueOnce(new Error("provider down"));
    expect((await quoteMessageService.testSend("o-d", "u-d")).status).toBe("not_sent");
    expect((await quoteMessageService.testSend("o-d", "u-d")).status).toBe("sent");
  });

  it("refuses a second test within 60 seconds with a 429, per person", async () => {
    await quoteMessageService.testSend("o-e", "u-e");
    await expect(quoteMessageService.testSend("o-e", "u-e")).rejects.toMatchObject({ statusCode: 429 });
    expect(sendSms).toHaveBeenCalledTimes(1);
    await expect(quoteMessageService.testSend("o-e", "u-f")).resolves.toMatchObject({ status: "sent" });
  });

  it("does not arm the guard for a not_sent answer", async () => {
    vi.mocked(userRepository.findById).mockResolvedValueOnce({ ...USER, phoneNumber: "" } as never);
    await quoteMessageService.testSend("o-g", "u-g");
    await expect(quoteMessageService.testSend("o-g", "u-g")).resolves.toMatchObject({ status: "sent" });
  });
});
