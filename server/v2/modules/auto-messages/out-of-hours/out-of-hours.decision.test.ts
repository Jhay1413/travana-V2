import { describe, expect, it } from "vitest";
import type { SsWebhookEvent } from "../../sendseven-webhook/sendseven-webhook.types";
import { aiMayAnswer, answeredSince, isCustomerInbound, isOwnMeta, replyChannelOf } from "./out-of-hours.decision";

const inbound = (over: Partial<NonNullable<SsWebhookEvent["data"]>["message"]> = {}, type = "message.received"): SsWebhookEvent => ({
  type,
  data: { message: { id: "m1", conversation_id: "c1", direction: "inbound", ...over } },
});

describe("isCustomerInbound", () => {
  it("accepts a new inbound customer message", () => {
    expect(isCustomerInbound(inbound())).toBe(true);
  });
  it("ignores outbound messages", () => expect(isCustomerInbound(inbound({ direction: "outbound" }))).toBe(false));
  it("ignores status and other events", () => {
    expect(isCustomerInbound(inbound({}, "message.sent"))).toBe(false);
    expect(isCustomerInbound(inbound({}, "message.status"))).toBe(false);
    expect(isCustomerInbound(inbound({}, "conversation.updated"))).toBe(false);
    expect(isCustomerInbound(inbound({}, "comment.received"))).toBe(false);
  });
  it("ignores echoes of our own messages (AI or automatic)", () => {
    expect(isCustomerInbound(inbound({ meta: { source: "travana-ai" } }))).toBe(false);
    expect(isCustomerInbound(inbound({ meta: { source: "travana-auto" } }))).toBe(false);
  });
  it("ignores a message with no conversation and an empty event", () => {
    expect(isCustomerInbound(inbound({ conversation_id: undefined }))).toBe(false);
    expect(isCustomerInbound({ type: "message.received" })).toBe(false);
  });
  it("ignores an internal note", () => {
    expect(isCustomerInbound(inbound({ is_internal: true } as never))).toBe(false);
  });
});

describe("isOwnMeta", () => {
  it("knows our two sources only", () => {
    expect(isOwnMeta({ source: "travana-ai" })).toBe(true);
    expect(isOwnMeta({ source: "travana-auto" })).toBe(true);
    expect(isOwnMeta({ source: "travana-agent" })).toBe(false);
    expect(isOwnMeta(null)).toBe(false);
  });
});

describe("replyChannelOf", () => {
  it("allows WhatsApp, Messenger and Instagram", () => {
    expect(replyChannelOf("whatsapp")).toBe("whatsapp");
    expect(replyChannelOf("Messenger")).toBe("messenger");
    expect(replyChannelOf("instagram")).toBe("instagram");
  });
  it("never email, SMS, live chat or unknown", () => {
    for (const t of ["email", "sms", "live_chat", "", null, undefined]) expect(replyChannelOf(t)).toBeNull();
  });
});

describe("aiMayAnswer", () => {
  const on = { autoReplyEnabled: true, autoReplyMode: "send", autoReplyEnabledAt: new Date("2026-01-01") };
  const state = (over: Record<string, unknown> = {}) => ({ aiOverride: null, context: null, needsHuman: false, ...over }) as never;

  it("is false when the AI reply is off or missing", () => {
    expect(aiMayAnswer({ integration: null, state: state(), clientAiEnabled: true })).toBe(false);
    expect(aiMayAnswer({ integration: { ...on, autoReplyEnabled: false }, state: state({ aiOverride: "enabled" }), clientAiEnabled: true })).toBe(false);
  });
  it("is false in draft mode (it only writes a note for staff)", () => {
    expect(aiMayAnswer({ integration: { ...on, autoReplyMode: "draft" }, state: state({ aiOverride: "enabled" }), clientAiEnabled: true })).toBe(false);
  });
  it("is false when an agent switched the AI off for the conversation", () => {
    expect(aiMayAnswer({ integration: on, state: state({ aiOverride: "disabled" }), clientAiEnabled: true })).toBe(false);
    expect(aiMayAnswer({ integration: on, state: state({ needsHuman: true, context: { handoffReason: "manual_disable" } }), clientAiEnabled: false })).toBe(false);
  });
  it("is true in send mode with an enabled override or an opted-in client", () => {
    expect(aiMayAnswer({ integration: on, state: state({ aiOverride: "enabled" }), clientAiEnabled: false })).toBe(true);
    expect(aiMayAnswer({ integration: on, state: state(), clientAiEnabled: true })).toBe(true);
  });
  it("default-on conversations: true when new or not yet checked, false once known to be old", () => {
    expect(aiMayAnswer({ integration: on, state: state(), clientAiEnabled: false })).toBe(true);
    expect(aiMayAnswer({ integration: on, state: null, clientAiEnabled: false })).toBe(true);
    expect(aiMayAnswer({ integration: on, state: state({ context: { newConversation: true } }), clientAiEnabled: false })).toBe(true);
    expect(aiMayAnswer({ integration: on, state: state({ context: { newConversation: false } }), clientAiEnabled: false })).toBe(false);
  });
  it("is false with no override, no opted-in client and no enable date", () => {
    expect(aiMayAnswer({ integration: { ...on, autoReplyEnabledAt: null }, state: state(), clientAiEnabled: false })).toBe(false);
  });
});

describe("answeredSince", () => {
  const since = new Date("2026-06-10T16:30:00Z");
  const msg = (over: Record<string, unknown>) => ({ id: "x", direction: "outbound", created_at: "2026-06-10T18:00:00Z", ...over }) as never;
  it("is true for an outbound message after the closing time", () => {
    expect(answeredSince([msg({})], since)).toBe(true);
  });
  it("is false for an older outbound, an inbound, an internal note or nothing", () => {
    expect(answeredSince([msg({ created_at: "2026-06-10T15:00:00Z" })], since)).toBe(false);
    expect(answeredSince([msg({ direction: "inbound" })], since)).toBe(false);
    expect(answeredSince([msg({ is_internal: true })], since)).toBe(false);
    expect(answeredSince([msg({ meta: { is_internal_note: true } })], since)).toBe(false);
    expect(answeredSince([], since)).toBe(false);
  });
  it("counts an outbound at exactly the closing instant, and one with no readable time", () => {
    expect(answeredSince([msg({ created_at: "2026-06-10T16:30:00Z" })], since)).toBe(true);
    expect(answeredSince([msg({ created_at: undefined })], since)).toBe(true);
  });
});
