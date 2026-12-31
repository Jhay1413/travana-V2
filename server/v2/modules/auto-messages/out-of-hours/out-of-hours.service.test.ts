import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../../../realtime/realtime.service", () => ({ realtimeService: { publish: vi.fn() } }));
vi.mock("../../../utils/sendseven", () => ({ runWithSendSevenConfigAsync: vi.fn((_c: unknown, fn: () => Promise<unknown>) => fn()) }));
vi.mock("../../conversation-integration/conversation-integration.repository", () => ({ conversationIntegrationRepository: { findByOrg: vi.fn() } }));
vi.mock("../../conversation-integration/conversation-integration.service", () => ({ conversationIntegrationService: { resolveConfig: vi.fn() } }));
vi.mock("../../conversations/conversations.repository", () => ({ conversationsRepository: { getById: vi.fn() } }));
vi.mock("../../customer-messaging/customer-messaging-whatsapp.service", () => ({ isHandledByHomeworker: vi.fn() }));
// The staff-send follow-ups (pause the AI, auto-assign, "a colleague replied"). The reply must never reach them.
vi.mock("../../messages/messages.service", () => ({ messagesService: { send: vi.fn(), afterStaffSend: vi.fn() } }));
vi.mock("../../conversations/conversations.service", () => ({ conversationsService: { autoAssignReplier: vi.fn() } }));
vi.mock("../../sendseven-webhook/sendseven-webhook.service", () => ({ sendsevenWebhookService: { pauseAiForStaffReply: vi.fn() } }));
vi.mock("../../messages/messages.repository", () => ({ messagesRepository: { list: vi.fn(), send: vi.fn() } }));
vi.mock("../../organization/organization.repository", () => ({ organizationRepository: { findById: vi.fn() } }));
vi.mock("../../portal-inbox/portal-inbox.service", () => ({ portalInboxService: { replyAutomatic: vi.fn() } }));
vi.mock("../../sendseven-webhook/conversation-state.repository", () => ({ conversationStateRepository: { find: vi.fn() } }));
vi.mock("../../sendseven-webhook/identity.service", () => ({ findExistingClientReadOnly: vi.fn() }));
vi.mock("../../sendseven-webhook/sendseven-webhook.repository", () => ({ sendsevenWebhookRepository: { markOurMessage: vi.fn() } }));
vi.mock("../../usage/usage.service", () => ({ usageService: { recordSendsevenSend: vi.fn() } }));
vi.mock("../auto-messages.repository", () => ({
  autoMessagesRepository: { findRulesForPurpose: vi.fn(), hasLedgerRow: vi.fn() },
  isUndefinedTable: vi.fn(),
}));
vi.mock("./out-of-hours.repository", () => ({
  outOfHoursRepository: {
    findClient: vi.fn(),
    findClientAnyOrg: vi.fn(),
    findBranch: vi.fn(),
    listShopBranches: vi.fn(),
    claimPeriod: vi.fn(),
    hasPortalAgentMessageSince: vi.fn(),
  },
}));

import { realtimeService } from "../../../realtime/realtime.service";
import { conversationIntegrationRepository } from "../../conversation-integration/conversation-integration.repository";
import { conversationIntegrationService } from "../../conversation-integration/conversation-integration.service";
import { conversationsRepository } from "../../conversations/conversations.repository";
import { isHandledByHomeworker } from "../../customer-messaging/customer-messaging-whatsapp.service";
import { messagesRepository } from "../../messages/messages.repository";
import { messagesService } from "../../messages/messages.service";
import { conversationsService } from "../../conversations/conversations.service";
import { sendsevenWebhookService } from "../../sendseven-webhook/sendseven-webhook.service";
import { organizationRepository } from "../../organization/organization.repository";
import { portalInboxService } from "../../portal-inbox/portal-inbox.service";
import { conversationStateRepository } from "../../sendseven-webhook/conversation-state.repository";
import { findExistingClientReadOnly } from "../../sendseven-webhook/identity.service";
import { sendsevenWebhookRepository } from "../../sendseven-webhook/sendseven-webhook.repository";
import type { SsWebhookEvent } from "../../sendseven-webhook/sendseven-webhook.types";
import { autoMessagesRepository } from "../auto-messages.repository";
import { outOfHoursRepository } from "./out-of-hours.repository";
import { outOfHoursService } from "./out-of-hours.service";
import { usageService } from "../../usage/usage.service";

const ORG = "org-1";
const CONV = "conv-1";
const CLIENT = "client-1";
// Wednesday 10 June 2026, 23:00 UK. The shop (Mon-Fri 09:00-17:30) closed at 17:30 UK = 16:30Z.
const NIGHT = new Date("2026-06-10T22:00:00Z");
const OPEN = new Date("2026-06-10T10:00:00Z");
const PERIOD_KEY = "2026-06-10T16:30:00.000Z";

const hours = ["Mon", "Tue", "Wed", "Thu", "Fri"].map((day) => ({ day, open: true, openTime: "09:00", closeTime: "17:30" }));
const branch = { id: "b1", isDefault: true, branchType: "shop", openingHours: hours, bankHolidaysOpen: false };
const rule = { enabled: true, smsBody: "We are closed right now. We will reply when we open." };
const client = { id: CLIENT, orgId: ORG, firstName: "Sam", surename: "Lee", email: null, phoneNumber: "07700900123", smsOptIn: true, branchId: "b1", createdBy: null, aiReplyEnabled: false };

const event = (over: Record<string, unknown> = {}): SsWebhookEvent => ({
  type: "message.received",
  data: { message: { id: "m1", conversation_id: CONV, channel_id: "ch1", contact_id: "ct1", direction: "inbound", text: "hi", ...over } },
});

const repo = vi.mocked(outOfHoursRepository);
const rules = vi.mocked(autoMessagesRepository);

beforeEach(() => {
  vi.resetAllMocks();
  rules.findRulesForPurpose.mockResolvedValue([rule] as never);
  rules.hasLedgerRow.mockResolvedValue(false);
  vi.mocked(organizationRepository.findById).mockResolvedValue({ id: ORG, isActive: true } as never);
  vi.mocked(conversationStateRepository.find).mockResolvedValue({ clientId: CLIENT, aiOverride: null, context: null, needsHuman: false } as never);
  vi.mocked(findExistingClientReadOnly).mockResolvedValue(null);
  repo.findClient.mockResolvedValue(client);
  repo.findClientAnyOrg.mockResolvedValue(client);
  repo.findBranch.mockResolvedValue(branch);
  repo.listShopBranches.mockResolvedValue([branch]);
  repo.claimPeriod.mockResolvedValue("won");
  repo.hasPortalAgentMessageSince.mockResolvedValue(false);
  vi.mocked(isHandledByHomeworker).mockResolvedValue(false);
  vi.mocked(conversationIntegrationRepository.findByOrg).mockResolvedValue({ autoReplyEnabled: false, autoReplyMode: "draft", autoReplyEnabledAt: null } as never);
  vi.mocked(conversationIntegrationService.resolveConfig).mockResolvedValue({ baseUrl: "x", token: "t" } as never);
  vi.mocked(conversationsRepository.getById).mockResolvedValue({ id: CONV, channel_id: "ch1", channel_type: "whatsapp" } as never);
  vi.mocked(messagesRepository.list).mockResolvedValue({ items: [{ id: "i1", direction: "inbound", created_at: "2026-06-10T21:59:00Z" }] } as never);
  vi.mocked(messagesRepository.send).mockResolvedValue({ id: "out-1" } as never);
  vi.mocked(sendsevenWebhookRepository.markOurMessage).mockResolvedValue(undefined);
  vi.mocked(portalInboxService.replyAutomatic).mockResolvedValue(undefined);
});

describe("SendSeven channels: the reply", () => {
  it("is not a staff reply: it never pauses the AI, auto-assigns the conversation or goes through the staff-send path", async () => {
    await outOfHoursService.handleSendSevenMessage(ORG, event(), NIGHT);
    expect(messagesRepository.send).toHaveBeenCalledTimes(1);
    expect(sendsevenWebhookService.pauseAiForStaffReply).not.toHaveBeenCalled();
    expect(conversationsService.autoAssignReplier).not.toHaveBeenCalled();
    expect(messagesService.send).not.toHaveBeenCalled();
    expect(messagesService.afterStaffSend).not.toHaveBeenCalled();
  });

  it("sends the saved text once, marked automatic, on the message's channel", async () => {
    const r = await outOfHoursService.handleSendSevenMessage(ORG, event(), NIGHT);
    expect(r).toEqual({ status: "sent" });
    expect(messagesRepository.send).toHaveBeenCalledTimes(1);
    expect(messagesRepository.send).toHaveBeenCalledWith({
      conversation_id: CONV,
      channel_id: "ch1",
      message_type: "text",
      text: rule.smsBody,
      meta: { source: "travana-auto", auto_message: "out_of_hours" },
    });
    expect(sendsevenWebhookRepository.markOurMessage).toHaveBeenCalledWith("out-1", ORG);
    expect(realtimeService.publish).toHaveBeenCalledWith(ORG, { type: "message.sent", conversationId: CONV });
  });

  it("records an automatic out-of-hours send with the conversation's channel and no user, without waiting on it", async () => {
    vi.mocked(conversationsRepository.getById).mockResolvedValue({ id: CONV, channel_id: "ch1", channel_type: "messenger" } as never);
    vi.mocked(usageService.recordSendsevenSend).mockReturnValue(new Promise<void>(() => undefined));
    expect(await outOfHoursService.handleSendSevenMessage(ORG, event(), NIGHT)).toEqual({ status: "sent" });
    expect(usageService.recordSendsevenSend).toHaveBeenCalledWith(
      { orgId: ORG, source: "auto" },
      { type: "out_of_hours", channelId: "ch1", channelType: "messenger" },
    );
  });

  it("keys the ledger by the start of this closed period", async () => {
    await outOfHoursService.handleSendSevenMessage(ORG, event(), NIGHT);
    expect(repo.claimPeriod).toHaveBeenCalledWith({ orgId: ORG, conversationId: CONV, periodKey: PERIOD_KEY });
    expect(rules.hasLedgerRow).toHaveBeenCalledWith(expect.objectContaining({ purpose: "out_of_hours", subjectType: "conversation", subjectId: CONV, periodKey: PERIOD_KEY }));
  });

  it("the claim goes in BEFORE the send", async () => {
    const order: string[] = [];
    repo.claimPeriod.mockImplementation(async () => (order.push("claim"), "won"));
    vi.mocked(messagesRepository.send).mockImplementation(async () => (order.push("send"), { id: "o" } as never));
    await outOfHoursService.handleSendSevenMessage(ORG, event(), NIGHT);
    expect(order).toEqual(["claim", "send"]);
  });

  it("allows Messenger and Instagram", async () => {
    for (const channel_type of ["messenger", "instagram"]) {
      vi.mocked(messagesRepository.send).mockClear();
      vi.mocked(conversationsRepository.getById).mockResolvedValue({ id: CONV, channel_id: "ch1", channel_type } as never);
      expect((await outOfHoursService.handleSendSevenMessage(ORG, event(), NIGHT)).status).toBe("sent");
    }
  });

  it("falls back to the default shop branch when the conversation has no linked client", async () => {
    vi.mocked(conversationStateRepository.find).mockResolvedValue(null);
    repo.findClient.mockClear();
    const r = await outOfHoursService.handleSendSevenMessage(ORG, event(), NIGHT);
    expect(r.status).toBe("sent");
    expect(repo.findClient).not.toHaveBeenCalled();
    expect(repo.findBranch).not.toHaveBeenCalled();
    expect(repo.listShopBranches).toHaveBeenCalledWith(ORG);
  });

  it("uses a read-only contact match when the state row has no client", async () => {
    vi.mocked(conversationStateRepository.find).mockResolvedValue(null);
    vi.mocked(findExistingClientReadOnly).mockResolvedValue(CLIENT);
    await outOfHoursService.handleSendSevenMessage(ORG, event(), NIGHT);
    expect(repo.findClient).toHaveBeenCalledWith(ORG, CLIENT);
    expect(repo.findBranch).toHaveBeenCalledWith(ORG, "b1");
  });
});

describe("SendSeven channels: nothing is sent", () => {
  const nothingSent = () => {
    expect(messagesRepository.send).not.toHaveBeenCalled();
    expect(portalInboxService.replyAutomatic).not.toHaveBeenCalled();
  };

  it("when the message is off (no rule, disabled, or no body)", async () => {
    for (const rows of [[], [{ enabled: false, smsBody: "x" }], [{ enabled: true, smsBody: "x" }, { enabled: false, smsBody: "x" }], [{ enabled: true, smsBody: "  " }], [{ enabled: true, smsBody: null }], [{ enabled: true, smsBody: "x".repeat(481) }]]) {
      rules.findRulesForPurpose.mockResolvedValue(rows as never);
      expect(await outOfHoursService.handleSendSevenMessage(ORG, event(), NIGHT)).toEqual({ status: "skipped", reason: "rule_off" });
    }
    nothingSent();
    expect(repo.claimPeriod).not.toHaveBeenCalled();
  });

  it("for anything that is not a new customer message", async () => {
    for (const e of [
      event({ direction: "outbound" }),
      { ...event(), type: "message.sent" },
      { ...event(), type: "message.status" },
      event({ meta: { source: "travana-auto" } }),
      event({ meta: { source: "travana-ai" } }),
    ] as SsWebhookEvent[]) {
      expect(await outOfHoursService.handleSendSevenMessage(ORG, e, NIGHT)).toEqual({ status: "skipped", reason: "not_customer_message" });
    }
    expect(rules.findRulesForPurpose).not.toHaveBeenCalled();
    nothingSent();
  });

  it("while the shop is open", async () => {
    expect(await outOfHoursService.handleSendSevenMessage(ORG, event(), OPEN)).toEqual({ status: "skipped", reason: "shop_open" });
    nothingSent();
  });

  it("when the branch has no opening hours, or there is no branch at all", async () => {
    repo.findBranch.mockResolvedValue({ ...branch, openingHours: [] });
    expect(await outOfHoursService.handleSendSevenMessage(ORG, event(), NIGHT)).toEqual({ status: "skipped", reason: "no_opening_hours" });
    repo.findBranch.mockResolvedValue(null);
    expect(await outOfHoursService.handleSendSevenMessage(ORG, event(), NIGHT)).toEqual({ status: "skipped", reason: "no_opening_hours" });
    nothingSent();
  });

  it("once the period already has a ledger row", async () => {
    rules.hasLedgerRow.mockResolvedValue(true);
    expect(await outOfHoursService.handleSendSevenMessage(ORG, event(), NIGHT)).toEqual({ status: "skipped", reason: "already_sent" });
    nothingSent();
  });

  it("when the AI auto-reply is in auto mode for the conversation", async () => {
    vi.mocked(conversationIntegrationRepository.findByOrg).mockResolvedValue({ autoReplyEnabled: true, autoReplyMode: "send", autoReplyEnabledAt: null } as never);
    vi.mocked(conversationStateRepository.find).mockResolvedValue({ clientId: CLIENT, aiOverride: "enabled", context: null, needsHuman: false } as never);
    expect(await outOfHoursService.handleSendSevenMessage(ORG, event(), NIGHT)).toEqual({ status: "skipped", reason: "ai_auto_reply" });
    nothingSent();
    expect(repo.claimPeriod).not.toHaveBeenCalled();
  });

  it("still answers when the AI is on but only drafts, or is switched off for that conversation", async () => {
    vi.mocked(conversationIntegrationRepository.findByOrg).mockResolvedValue({ autoReplyEnabled: true, autoReplyMode: "draft", autoReplyEnabledAt: new Date() } as never);
    expect((await outOfHoursService.handleSendSevenMessage(ORG, event(), NIGHT)).status).toBe("sent");
    vi.mocked(conversationIntegrationRepository.findByOrg).mockResolvedValue({ autoReplyEnabled: true, autoReplyMode: "send", autoReplyEnabledAt: new Date() } as never);
    vi.mocked(conversationStateRepository.find).mockResolvedValue({ clientId: CLIENT, aiOverride: "disabled", context: null, needsHuman: false } as never);
    repo.claimPeriod.mockResolvedValue("won");
    expect((await outOfHoursService.handleSendSevenMessage(ORG, event(), NIGHT)).status).toBe("sent");
  });

  it("when staff (or anyone) already replied since the shop closed", async () => {
    vi.mocked(messagesRepository.list).mockResolvedValue({ items: [{ id: "o9", direction: "outbound", created_at: "2026-06-10T18:00:00Z" }] } as never);
    expect(await outOfHoursService.handleSendSevenMessage(ORG, event(), NIGHT)).toEqual({ status: "skipped", reason: "staff_replied" });
    nothingSent();
    expect(repo.claimPeriod).not.toHaveBeenCalled();
  });

  it("an old reply from before the shop closed does not count", async () => {
    vi.mocked(messagesRepository.list).mockResolvedValue({ items: [{ id: "o9", direction: "outbound", created_at: "2026-06-10T12:00:00Z" }] } as never);
    expect((await outOfHoursService.handleSendSevenMessage(ORG, event(), NIGHT)).status).toBe("sent");
  });

  it("for a homeworker-handled client", async () => {
    vi.mocked(isHandledByHomeworker).mockResolvedValue(true);
    expect(await outOfHoursService.handleSendSevenMessage(ORG, event(), NIGHT)).toEqual({ status: "skipped", reason: "homeworker" });
    nothingSent();
  });

  it("on email, SMS and anything that is not WhatsApp, Messenger or Instagram", async () => {
    for (const channel_type of ["email", "sms", "live_chat"]) {
      vi.mocked(conversationsRepository.getById).mockResolvedValue({ id: CONV, channel_id: "ch1", channel_type } as never);
      expect(await outOfHoursService.handleSendSevenMessage(ORG, event(), NIGHT)).toEqual({ status: "skipped", reason: "channel_not_allowed" });
    }
    nothingSent();
    expect(repo.claimPeriod).not.toHaveBeenCalled();
  });

  it("for a suspended agency", async () => {
    vi.mocked(organizationRepository.findById).mockResolvedValue({ id: ORG, isActive: false } as never);
    expect(await outOfHoursService.handleSendSevenMessage(ORG, event(), NIGHT)).toEqual({ status: "skipped", reason: "org_suspended" });
    nothingSent();
  });

  it("when SendSeven is not connected", async () => {
    vi.mocked(conversationIntegrationService.resolveConfig).mockResolvedValue(null as never);
    expect(await outOfHoursService.handleSendSevenMessage(ORG, event(), NIGHT)).toEqual({ status: "skipped", reason: "not_connected" });
    nothingSent();
  });

  it("when the ledger table is missing", async () => {
    repo.claimPeriod.mockResolvedValue("unavailable");
    expect(await outOfHoursService.handleSendSevenMessage(ORG, event(), NIGHT)).toEqual({ status: "skipped", reason: "ledger_unavailable" });
    nothingSent();
  });
});

describe("SendSeven channels: the race and failures", () => {
  it("a second simultaneous message loses the claim and sends nothing", async () => {
    repo.claimPeriod.mockResolvedValueOnce("won").mockResolvedValueOnce("lost");
    const [a, b] = await Promise.all([
      outOfHoursService.handleSendSevenMessage(ORG, event({ id: "m1" }), NIGHT),
      outOfHoursService.handleSendSevenMessage(ORG, event({ id: "m2" }), NIGHT),
    ]);
    expect([a.status, b.status].sort()).toEqual(["sent", "skipped"]);
    expect(b.status === "skipped" ? b : a).toEqual({ status: "skipped", reason: "lost_race" });
    expect(messagesRepository.send).toHaveBeenCalledTimes(1);
  });

  it("a failed send keeps the ledger row (claimed once, not retried) and reports send_failed", async () => {
    vi.mocked(messagesRepository.send).mockRejectedValue(new Error("provider down"));
    const spy = vi.spyOn(console, "error").mockImplementation(() => undefined);
    expect(await outOfHoursService.handleSendSevenMessage(ORG, event(), NIGHT)).toEqual({ status: "send_failed" });
    expect(repo.claimPeriod).toHaveBeenCalledTimes(1);
    expect(messagesRepository.send).toHaveBeenCalledTimes(1);
    expect(sendsevenWebhookRepository.markOurMessage).not.toHaveBeenCalled();
    expect(spy).toHaveBeenCalled();
    spy.mockRestore();
  });

  it("a failure to read the message list throws before anything is claimed or sent", async () => {
    vi.mocked(messagesRepository.list).mockRejectedValue(new Error("boom"));
    await expect(outOfHoursService.handleSendSevenMessage(ORG, event(), NIGHT)).rejects.toThrow("boom");
    expect(repo.claimPeriod).not.toHaveBeenCalled();
    expect(messagesRepository.send).not.toHaveBeenCalled();
  });

  it("an unreadable rules table throws (the hook swallows it) and nothing is sent", async () => {
    rules.findRulesForPurpose.mockRejectedValue(new Error("db"));
    await expect(outOfHoursService.handleSendSevenMessage(ORG, event(), NIGHT)).rejects.toThrow("db");
    expect(messagesRepository.send).not.toHaveBeenCalled();
  });
});

describe("Customer Hub (portal)", () => {
  it("sends the saved text once through the portal inbox, keyed by portal:<clientId>", async () => {
    expect(await outOfHoursService.handlePortalMessage(CLIENT, NIGHT)).toEqual({ status: "sent" });
    expect(portalInboxService.replyAutomatic).toHaveBeenCalledWith(ORG, CLIENT, rule.smsBody);
    expect(repo.claimPeriod).toHaveBeenCalledWith({ orgId: ORG, conversationId: `portal:${CLIENT}`, periodKey: PERIOD_KEY });
  });

  it("claims before it sends", async () => {
    const order: string[] = [];
    repo.claimPeriod.mockImplementation(async () => (order.push("claim"), "won"));
    vi.mocked(portalInboxService.replyAutomatic).mockImplementation(async () => void order.push("send"));
    await outOfHoursService.handlePortalMessage(CLIENT, NIGHT);
    expect(order).toEqual(["claim", "send"]);
  });

  it.each([
    ["off", () => rules.findRulesForPurpose.mockResolvedValue([]), "rule_off"],
    ["open", () => undefined, "shop_open"],
    ["period already answered", () => rules.hasLedgerRow.mockResolvedValue(true), "already_sent"],
    ["staff replied in the Hub", () => repo.hasPortalAgentMessageSince.mockResolvedValue(true), "staff_replied"],
    ["homeworker", () => vi.mocked(isHandledByHomeworker).mockResolvedValue(true), "homeworker"],
    ["lost race", () => repo.claimPeriod.mockResolvedValue("lost"), "lost_race"],
    ["no branch hours", () => repo.findBranch.mockResolvedValue({ ...branch, openingHours: [] }), "no_opening_hours"],
  ])("sends nothing: %s", async (name, arrange, reason) => {
    arrange();
    const r = await outOfHoursService.handlePortalMessage(CLIENT, name === "open" ? OPEN : NIGHT);
    expect(r).toEqual({ status: "skipped", reason });
    expect(portalInboxService.replyAutomatic).not.toHaveBeenCalled();
  });

  it("an unknown or agency-less client", async () => {
    repo.findClientAnyOrg.mockResolvedValue(null);
    expect(await outOfHoursService.handlePortalMessage(CLIENT, NIGHT)).toEqual({ status: "skipped", reason: "client_not_found" });
    repo.findClientAnyOrg.mockResolvedValue({ ...client, orgId: null });
    expect(await outOfHoursService.handlePortalMessage(CLIENT, NIGHT)).toEqual({ status: "skipped", reason: "client_not_found" });
  });

  it("a failed portal send is reported, not thrown, and not retried", async () => {
    vi.mocked(portalInboxService.replyAutomatic).mockRejectedValue(new Error("db"));
    const spy = vi.spyOn(console, "error").mockImplementation(() => undefined);
    expect(await outOfHoursService.handlePortalMessage(CLIENT, NIGHT)).toEqual({ status: "send_failed" });
    expect(repo.claimPeriod).toHaveBeenCalledTimes(1);
    spy.mockRestore();
  });
});
