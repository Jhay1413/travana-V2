import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../../utils/encryption", () => ({ decrypt: vi.fn(), encrypt: vi.fn() }));
vi.mock("../../utils/public-url", () => ({ getPublicBaseUrl: vi.fn() }));
vi.mock("../../utils/sendseven", () => ({ runWithSendSevenConfigAsync: vi.fn(), sendSevenRequest: vi.fn() }));
vi.mock("../conversation-integration/conversation-integration.repository", () => ({ conversationIntegrationRepository: { findByOrg: vi.fn() } }));
vi.mock("../conversation-integration/conversation-integration.service", () => ({ conversationIntegrationService: { resolveConfig: vi.fn() } }));
vi.mock("../../realtime/realtime.service", () => ({ realtimeService: { publish: vi.fn() } }));
vi.mock("../neon-client/neon-client.service", () => ({ neonClientService: {} }));
vi.mock("./conversation-state.repository", () => ({ conversationStateRepository: { ensure: vi.fn(), setNeedsHuman: vi.fn() } }));
vi.mock("./identity.service", () => ({ systemScope: vi.fn() }));
vi.mock("./reply-debounce.service", () => ({ scheduleInboundReply: vi.fn() }));
vi.mock("./reply-worker.service", () => ({ replyWorker: { handleInbound: vi.fn() } }));
vi.mock("./sendseven-webhook.repository", () => ({ sendsevenWebhookRepository: { isOurMessage: vi.fn() } }));
vi.mock("../auto-messages/out-of-hours/out-of-hours.hook", () => ({ onSendSevenInbound: vi.fn() }));

import { conversationIntegrationRepository } from "../conversation-integration/conversation-integration.repository";
import { onSendSevenInbound } from "../auto-messages/out-of-hours/out-of-hours.hook";
import { conversationStateRepository } from "./conversation-state.repository";
import { scheduleInboundReply } from "./reply-debounce.service";
import { sendsevenWebhookRepository } from "./sendseven-webhook.repository";
import { sendsevenWebhookService } from "./sendseven-webhook.service";
import type { SsWebhookEvent } from "./sendseven-webhook.types";

const event = (type: string, direction: "inbound" | "outbound", meta?: Record<string, unknown>): SsWebhookEvent => ({
  type,
  data: { message: { id: "m1", conversation_id: "c1", direction, text: "hi", ...(meta ? { meta } : {}) } },
});

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(conversationIntegrationRepository.findByOrg).mockResolvedValue({ autoReplyEnabled: false } as never);
  vi.mocked(sendsevenWebhookRepository.isOurMessage).mockResolvedValue(false);
});

describe("the out-of-hours hook in process()", () => {
  it("is called once for an inbound customer message, even with the AI off", async () => {
    await sendsevenWebhookService.process("org-1", event("message.received", "inbound"));
    expect(onSendSevenInbound).toHaveBeenCalledTimes(1);
    expect(onSendSevenInbound).toHaveBeenCalledWith("org-1", expect.objectContaining({ type: "message.received" }));
    expect(scheduleInboundReply).not.toHaveBeenCalled();
  });

  it("is called after the AI reply was scheduled, never instead of it", async () => {
    vi.mocked(conversationIntegrationRepository.findByOrg).mockResolvedValue({ autoReplyEnabled: true } as never);
    await sendsevenWebhookService.process("org-1", event("message.received", "inbound"));
    expect(scheduleInboundReply).toHaveBeenCalledTimes(1);
    expect(onSendSevenInbound).toHaveBeenCalledTimes(1);
  });

  it("is not called for outbound messages, status events or conversation updates", async () => {
    await sendsevenWebhookService.process("org-1", event("message.sent", "outbound"));
    await sendsevenWebhookService.process("org-1", event("message.received", "outbound"));
    await sendsevenWebhookService.process("org-1", { type: "conversation.updated", data: { conversation: { id: "c1" } } });
    expect(onSendSevenInbound).not.toHaveBeenCalled();
  });
});

describe("the echo of our own automatic message", () => {
  it("is not read as a colleague replying (the AI is not handed over)", async () => {
    vi.mocked(conversationIntegrationRepository.findByOrg).mockResolvedValue({ autoReplyEnabled: true } as never);
    await sendsevenWebhookService.process("org-1", event("message.sent", "outbound", { source: "travana-auto", auto_message: "out_of_hours" }));
    expect(conversationStateRepository.setNeedsHuman).not.toHaveBeenCalled();
  });

  it("a message with no marker is still read as a human reply", async () => {
    vi.mocked(conversationIntegrationRepository.findByOrg).mockResolvedValue({ autoReplyEnabled: true } as never);
    await sendsevenWebhookService.process("org-1", event("message.sent", "outbound"));
    expect(conversationStateRepository.setNeedsHuman).toHaveBeenCalledTimes(1);
  });
});
