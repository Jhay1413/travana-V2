import { beforeEach, describe, expect, it, vi } from "vitest";
import type { AutoMessageRule } from "@shared/schema";

vi.mock("../auto-messages.repository", () => ({ autoMessagesRepository: { findLiveTemplateDetails: vi.fn() } }));
vi.mock("../../conversation-integration/conversation-integration.service", () => ({ conversationIntegrationService: { resolveConfig: vi.fn() } }));
vi.mock("../../channels/channels.service", () => ({ channelsService: { listChannels: vi.fn(), channelHealth: vi.fn() } }));
vi.mock("../../whatsapp-templates/whatsapp-templates.repository", () => ({ whatsappTemplatesRepository: { list: vi.fn() } }));
vi.mock("../../../utils/sendseven", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../../utils/sendseven")>()),
  runWithSendSevenConfigAsync: async (_c: unknown, fn: () => Promise<unknown>) => fn(),
}));

import { autoMessagesRepository } from "../auto-messages.repository";
import { conversationIntegrationService } from "../../conversation-integration/conversation-integration.service";
import { channelsService } from "../../channels/channels.service";
import { whatsappTemplatesRepository } from "../../whatsapp-templates/whatsapp-templates.repository";
import { checkDetailsReady, resolveSendPlan, variablesFromDetails } from "./scheduled-messages-readiness.service";

const rule = (over: Partial<AutoMessageRule> = {}): AutoMessageRule =>
  ({ id: "r1", orgId: "org-a", purpose: "quote_follow_up", enabled: true, daysOffset: 2, sendAs: "shop", smsBody: null, templateName: "quote_nudge", templateChannelId: "ch1", templateLanguage: "en", updatedBy: null, createdAt: new Date(), updatedAt: new Date(), ...over }) as AutoMessageRule;

const channel = { id: "ch1", channel_type: "whatsapp", is_active: true, is_verified: true, name: "Shop" };
const template = (over: Record<string, unknown> = {}) => ({ id: "t1", name: "quote_nudge", language: "en", status: "APPROVED", body_text: "Hi {{1}}, your quote {{2}}", ...over });

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(autoMessagesRepository.findLiveTemplateDetails).mockResolvedValue(["first_name", "quote_link"]);
  vi.mocked(conversationIntegrationService.resolveConfig).mockResolvedValue({ apiKey: "k" } as never);
  vi.mocked(channelsService.listChannels).mockResolvedValue([channel] as never);
  vi.mocked(channelsService.channelHealth).mockResolvedValue({ has_errors: false, error_count: 0, integrations: [] });
  vi.mocked(whatsappTemplatesRepository.list).mockResolvedValue({ templates: [template()] } as never);
});

describe("variablesFromDetails", () => {
  it("numbers the details in order and maps them to sources", () => {
    expect(variablesFromDetails("quote_follow_up", ["first_name", "quote_link", "quote_valid_until"])).toEqual({
      "1": { source: "client_first_name" },
      "2": { source: "quote_link" },
      "3": { source: "quote_valid_until" },
    });
  });

  it("refuses a detail this message cannot fill in", () => {
    expect(variablesFromDetails("birthday", ["first_name", "quote_link"])).toBeNull();
    expect(variablesFromDetails("welcome_home", ["days_to_go"])).toBeNull();
    expect(variablesFromDetails("quote_follow_up", ["shop_phone"])).toBeNull();
    expect(variablesFromDetails("quote_follow_up", ["portal_link"])).toBeNull();
  });

  it("no details is fine (a template without placeholders)", () => {
    expect(variablesFromDetails("birthday", [])).toEqual({});
  });
});

describe("resolveSendPlan", () => {
  it("is ready for an approved template on a connected number", async () => {
    const r = await resolveSendPlan("quote_follow_up", rule());
    expect(r).toEqual({ ok: true, plan: { templateName: "quote_nudge", language: "en", channelId: "ch1", variables: { "1": { source: "client_first_name" }, "2": { source: "quote_link" } } } });
  });

  it("needs a chosen template", async () => {
    expect(await resolveSendPlan("quote_follow_up", rule({ templateName: null }))).toEqual({ ok: false, reason: "pick_template" });
    expect(await resolveSendPlan("quote_follow_up", rule({ templateChannelId: null }))).toEqual({ ok: false, reason: "pick_template" });
    expect(await resolveSendPlan("quote_follow_up", rule({ templateLanguage: null }))).toEqual({ ok: false, reason: "pick_template" });
  });

  it("a template that is not approved is not ready (pending, rejected, paused)", async () => {
    for (const status of ["PENDING", "REJECTED", "PAUSED", "DISABLED", undefined]) {
      vi.mocked(whatsappTemplatesRepository.list).mockResolvedValue({ templates: [template({ status })] } as never);
      expect(await resolveSendPlan("quote_follow_up", rule())).toEqual({ ok: false, reason: "template_not_approved" });
    }
  });

  it("a template that no longer exists is not ready", async () => {
    vi.mocked(whatsappTemplatesRepository.list).mockResolvedValue({ templates: [] } as never);
    expect(await resolveSendPlan("quote_follow_up", rule())).toEqual({ ok: false, reason: "template_missing" });
  });

  it("no SendSeven workspace, an unreachable SendSeven, or an unconnected number is not ready", async () => {
    vi.mocked(conversationIntegrationService.resolveConfig).mockResolvedValue(null as never);
    expect(await resolveSendPlan("quote_follow_up", rule())).toEqual({ ok: false, reason: "not_connected" });
    vi.mocked(conversationIntegrationService.resolveConfig).mockResolvedValue({ apiKey: "k" } as never);
    vi.mocked(channelsService.listChannels).mockRejectedValue(new Error("down"));
    expect(await resolveSendPlan("quote_follow_up", rule())).toEqual({ ok: false, reason: "not_connected" });
    vi.mocked(channelsService.listChannels).mockResolvedValue([{ ...channel, is_verified: false }] as never);
    expect(await resolveSendPlan("quote_follow_up", rule())).toEqual({ ok: false, reason: "not_connected" });
  });

  it("the template's own number is required: another connected number does not stand in", async () => {
    vi.mocked(channelsService.listChannels).mockResolvedValue([{ ...channel, id: "other" }] as never);
    expect(await resolveSendPlan("quote_follow_up", rule())).toEqual({ ok: false, reason: "not_connected" });
  });

  it("a number that needs reconnecting is not ready", async () => {
    vi.mocked(channelsService.channelHealth).mockResolvedValue({ has_errors: true, error_count: 1, integrations: [{ id: "ch1", name: "Shop", channel_type: "whatsapp", integration_type: null, connection_status: "disconnected", last_error: "token_invalidated", last_error_at: null, email_address: null }] });
    expect(await resolveSendPlan("quote_follow_up", rule())).toEqual({ ok: false, reason: "needs_reconnect" });
  });

  it("details that do not match the template's placeholders are not ready", async () => {
    vi.mocked(autoMessagesRepository.findLiveTemplateDetails).mockResolvedValue(["first_name"]);
    expect(await resolveSendPlan("quote_follow_up", rule())).toEqual({ ok: false, reason: "mapping_mismatch" });
  });

  it("a template made elsewhere (no stored details) is ready only without placeholders", async () => {
    vi.mocked(autoMessagesRepository.findLiveTemplateDetails).mockResolvedValue(null);
    expect(await resolveSendPlan("quote_follow_up", rule())).toEqual({ ok: false, reason: "mapping_mismatch" });
    vi.mocked(whatsappTemplatesRepository.list).mockResolvedValue({ templates: [template({ body_text: "Happy birthday!" })] } as never);
    expect((await resolveSendPlan("birthday", rule({ purpose: "birthday" }))).ok).toBe(true);
  });

  it("an unreadable details table is not ready", async () => {
    vi.mocked(autoMessagesRepository.findLiveTemplateDetails).mockRejectedValue(new Error("boom"));
    expect(await resolveSendPlan("quote_follow_up", rule())).toEqual({ ok: false, reason: "mapping_mismatch" });
  });
});

describe("checkDetailsReady", () => {
  it("reports a detail the message cannot fill in, otherwise nothing", async () => {
    expect(await checkDetailsReady("quote_follow_up", rule())).toBeNull();
    vi.mocked(autoMessagesRepository.findLiveTemplateDetails).mockResolvedValue(["shop_phone"]);
    expect(await checkDetailsReady("quote_follow_up", rule())).toBe("mapping_mismatch");
    expect(await checkDetailsReady("quote_follow_up", null)).toBeNull();
  });

  it("never throws", async () => {
    vi.mocked(autoMessagesRepository.findLiveTemplateDetails).mockRejectedValue(new Error("boom"));
    expect(await checkDetailsReady("quote_follow_up", rule())).toBeNull();
  });
});
