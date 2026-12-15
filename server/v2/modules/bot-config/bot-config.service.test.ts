import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("../conversation-integration/conversation-integration.repository", () => ({
  conversationIntegrationRepository: { findByOrg: vi.fn(), setAutoReplyMode: vi.fn() },
}));
vi.mock("../sendseven-webhook/sendseven-webhook.service", () => ({
  sendsevenWebhookService: { connectWebhook: vi.fn(), disconnectWebhook: vi.fn(), setAutoReply: vi.fn() },
}));
vi.mock("./bot-config.repository", () => ({ botConfigRepository: { findByOrg: vi.fn(), upsert: vi.fn() } }));

import { botConfigService } from "./bot-config.service";
import { botConfigRepository } from "./bot-config.repository";
import { conversationIntegrationRepository } from "../conversation-integration/conversation-integration.repository";

const PERSONA = { orgId: "o1", name: "Ava", persona: "secret persona", rules: [{ text: "r" }] };

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(botConfigRepository.findByOrg).mockResolvedValue(PERSONA as never);
  vi.mocked(conversationIntegrationRepository.findByOrg).mockResolvedValue({
    tenantId: "t1",
    autoReplyEnabled: true,
    autoReplyMode: "send",
    webhookSecret: "s",
  } as never);
});

describe("botConfigService agency view (Integrations Real-time card)", () => {
  it("returns the connection state but never the persona/rules", async () => {
    const status = await botConfigService.getAgencyStatus("o1");
    expect(status.config).toBeNull();
    expect(status.autoReply).toMatchObject({ enabled: true, mode: "send", provisioned: true, webhookConnected: true });
  });

  it("still returns the full config for the Super Admin path (getStatus)", async () => {
    expect((await botConfigService.getStatus("o1")).config).toEqual(PERSONA);
  });

  it("connect and disconnect also hide the persona", async () => {
    expect((await botConfigService.connectWebhook("o1")).config).toBeNull();
    expect((await botConfigService.disconnectWebhook("o1")).config).toBeNull();
  });
});
