import { describe, expect, it } from "vitest";
import {
  availableQuickRepliesValidator,
  createQuickReplyValidator,
  renderQuickReplyValidator,
  updateQuickReplyValidator,
} from "./quick-replies.validator";

const ok = { title: "Greeting", body: "Hi {{first_name}}, it is {{agent_name}}", channels: ["portal", "whatsapp"], visibility: "team" };
const ID = "6f9619ff-8b86-d011-b42d-00cf4fc964ff";
const parse = (body: unknown) => createQuickReplyValidator.safeParse({ body });

describe("create / update body", () => {
  it("accepts a valid reply and orders the channels", () => {
    const r = parse(ok);
    expect(r.success).toBe(true);
    if (r.success) expect(r.data.body.channels).toEqual(["whatsapp", "portal"]);
  });
  it("rejects empty or too long titles", () => {
    expect(parse({ ...ok, title: "  " }).success).toBe(false);
    expect(parse({ ...ok, title: "x".repeat(81) }).success).toBe(false);
    expect(parse({ ...ok, title: "x".repeat(80) }).success).toBe(true);
  });
  it("rejects empty or too long bodies", () => {
    expect(parse({ ...ok, body: "" }).success).toBe(false);
    expect(parse({ ...ok, body: "x".repeat(701) }).success).toBe(false);
    expect(parse({ ...ok, body: "x".repeat(700) }).success).toBe(true);
  });
  it("needs at least one allowed channel", () => {
    expect(parse({ ...ok, channels: [] }).success).toBe(false);
    expect(parse({ ...ok, channels: ["sms"] }).success).toBe(false);
    expect(parse({ ...ok, channels: ["email"] }).success).toBe(false);
  });
  it("only allows the five Inbox details", () => {
    expect(parse({ ...ok, body: "Call {{shop_phone}} about {{destination}} on {{departure_date}}" }).success).toBe(true);
    expect(parse({ ...ok, body: "Your link {{quote_link}}" }).success).toBe(false);
    expect(parse({ ...ok, body: "Hi {{nonsense}}" }).success).toBe(false);
  });
  it("refuses visibility other than team or me and unknown fields", () => {
    expect(parse({ ...ok, visibility: "everyone" }).success).toBe(false);
    expect(parse({ ...ok, orgId: "x" }).success).toBe(false);
  });
  it("update needs a uuid id", () => {
    expect(updateQuickReplyValidator.safeParse({ params: { id: "nope" }, body: ok }).success).toBe(false);
    expect(updateQuickReplyValidator.safeParse({ params: { id: ID }, body: ok }).success).toBe(true);
  });
});

describe("available and render", () => {
  it("channel is optional but must be one of the four", () => {
    expect(availableQuickRepliesValidator.safeParse({ query: {} }).success).toBe(true);
    expect(availableQuickRepliesValidator.safeParse({ query: { channel: "portal" } }).success).toBe(true);
    expect(availableQuickRepliesValidator.safeParse({ query: { channel: "email" } }).success).toBe(false);
  });
  it("render needs a conversation or a client", () => {
    expect(renderQuickReplyValidator.safeParse({ params: { id: ID }, body: {} }).success).toBe(false);
    expect(renderQuickReplyValidator.safeParse({ params: { id: ID }, body: { conversationId: "c1" } }).success).toBe(true);
    expect(renderQuickReplyValidator.safeParse({ params: { id: ID }, body: { clientId: ID } }).success).toBe(true);
    expect(renderQuickReplyValidator.safeParse({ params: { id: ID }, body: { clientId: "x" } }).success).toBe(false);
  });
});
