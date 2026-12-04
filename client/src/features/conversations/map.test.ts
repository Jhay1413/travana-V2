import { describe, expect, it } from "vitest";
import type { SsConversation } from "./api/conversations.api";
import type { SsMessage } from "./api/messages.api";
import { conversationActivityAt, displayHandle, looksLikePhone, toUiChannel, toUiConversation, toUiMessage } from "./map";

describe("displayHandle", () => {
  it("shows a whatsapp phone", () => {
    expect(displayHandle({ channel: "whatsapp", handle: "+447700900123" })).toBe("+447700900123");
  });
  it("shows an email", () => {
    expect(displayHandle({ channel: "email", handle: "a@b.com" })).toBe("a@b.com");
  });
  it("hides an opaque messenger id", () => {
    expect(displayHandle({ channel: "messenger", handle: "abc-1234" })).toBeNull();
  });
  it("hides an opaque instagram id", () => {
    expect(displayHandle({ channel: "instagram", handle: "ig_user_x" })).toBeNull();
  });
  it("shows a messenger contact with a real phone", () => {
    expect(displayHandle({ channel: "messenger", handle: "+44 7700 900123" })).toBe("+44 7700 900123");
  });
  it("returns null for an empty handle", () => {
    expect(displayHandle({ channel: "whatsapp", handle: "" })).toBeNull();
  });
  it("hides SendSeven's contact uuid even on whatsapp or sms", () => {
    expect(displayHandle({ channel: "whatsapp", handle: "7c9e6679-7425-40de-944b-e07fc1f90ae7" })).toBeNull();
    expect(displayHandle({ channel: "sms", handle: "7c9e6679-7425-40de-944b-e07fc1f90ae7" })).toBeNull();
  });
  it("hides a long numeric platform id", () => {
    expect(displayHandle({ channel: "messenger", handle: "2473811029384756112" })).toBeNull();
  });
});

describe("looksLikePhone", () => {
  it("accepts dialable numbers with 7 to 15 digits", () => {
    expect(looksLikePhone("+44 7700 900123")).toBe(true);
    expect(looksLikePhone("(020) 7946-0958")).toBe(true);
    expect(looksLikePhone("1234567")).toBe(true);
  });
  it("rejects short numbers, letters and over-long ids", () => {
    expect(looksLikePhone("123456")).toBe(false);
    expect(looksLikePhone("abc-1234567")).toBe(false);
    expect(looksLikePhone("1234567890123456")).toBe(false);
    expect(looksLikePhone(null)).toBe(false);
  });
});

describe("toUiConversation needs-reply seed", () => {
  const item = (over: Partial<SsConversation> = {}): SsConversation => ({
    id: "c1",
    tenant_id: "t",
    channel_id: "ch",
    status: "open",
    created_at: "2026-03-10T10:00:00Z",
    needs_reply: true,
    last_message: { text: "hi", direction: "inbound", created_at: "2026-03-10T10:00:00Z" },
    ...over,
  });
  it("carries the raw provider flag alongside unread", () => {
    const c = toUiConversation(item());
    expect(c.needsReply).toBe(true);
    expect(c.unread).toBe(true);
    expect(toUiConversation(item({ needs_reply: false })).needsReply).toBe(false);
  });
  it("does not flag a normal last message as a note", () => {
    expect(toUiConversation(item()).messages[0].isNote).toBeUndefined();
  });
  it("flags internal and system previews as notes", () => {
    const base = { text: "n", direction: "outbound", created_at: "2026-03-10T10:00:00Z" };
    expect(toUiConversation(item({ last_message: { ...base, is_internal: true } })).messages[0].isNote).toBe(true);
    expect(toUiConversation(item({ last_message: { ...base, message_type: "system" } })).messages[0].isNote).toBe(true);
  });
});

describe("toUiChannel", () => {
  it("maps the portal channel exactly, ahead of the email and SMS fallbacks", () => {
    expect(toUiChannel("portal", false, false)).toBe("portal");
    expect(toUiChannel("PORTAL", false, false)).toBe("portal");
    expect(toUiChannel("portal", true, true)).toBe("portal");
  });
  it("keeps the SendSeven mappings and the SMS fallback for unknown channels", () => {
    expect(toUiChannel("whatsapp_cloud", false, false)).toBe("whatsapp");
    expect(toUiChannel("instagram", false, false)).toBe("instagram");
    expect(toUiChannel("facebook_messenger", false, false)).toBe("messenger");
    expect(toUiChannel("smtp", true, false)).toBe("email");
    expect(toUiChannel("something-else", false, false)).toBe("sms");
    expect(toUiChannel(null, false, false)).toBe("sms");
  });
  it("does not let a channel merely containing 'portal' count as ours", () => {
    expect(toUiChannel("portal_sms", false, false)).toBe("sms");
  });
});

describe("toUiConversation for a portal conversation", () => {
  const portalItem = (over: Partial<SsConversation> = {}): SsConversation => ({
    id: "portal:0b7c9e66-7425-40de-944b-e07fc1f90ae7",
    tenant_id: "org",
    channel_id: "portal",
    channel_type: "portal",
    status: "open",
    created_at: "2026-03-10T09:00:00Z",
    client_id: "0b7c9e66-7425-40de-944b-e07fc1f90ae7",
    is_portal: true,
    is_email: false,
    is_live_chat: false,
    contact: { id: "0b7c9e66-7425-40de-944b-e07fc1f90ae7", name: "Ada Lovelace", phone: "07700900123", email: null },
    needs_reply: true,
    unread: true,
    unread_count: 2,
    tags: [],
    inbox_id: null,
    last_message_at: "2026-03-10T10:00:00Z",
    last_message: { text: "Hi there", direction: "inbound", created_at: "2026-03-10T10:00:00Z" },
    ...over,
  });

  it("is the Portal channel with the client attached", () => {
    const c = toUiConversation(portalItem());
    expect(c.channel).toBe("portal");
    expect(c.portalClientId).toBe("0b7c9e66-7425-40de-944b-e07fc1f90ae7");
    expect(c.contact.displayName).toBe("Ada Lovelace");
    expect(c.contact.handle).toBe("07700900123");
    expect(c.contact.handleLabel).toBe("Phone");
    expect(c.inboxId).toBeNull();
    expect(c.tags).toEqual([]);
  });

  it("takes read state from the portal's own unread flag, not from needs_reply", () => {
    expect(toUiConversation(portalItem({ unread: false, needs_reply: true })).unread).toBe(false);
    expect(toUiConversation(portalItem({ unread: false, needs_reply: true })).needsReply).toBe(true);
    expect(toUiConversation(portalItem({ unread: true, needs_reply: false })).unread).toBe(true);
  });

  it("falls back to needs_reply when no unread flag is sent", () => {
    expect(toUiConversation(portalItem({ unread: undefined, needs_reply: true })).unread).toBe(true);
  });

  it("does not give a SendSeven conversation a portal client or the portal read rule", () => {
    const c = toUiConversation({ ...portalItem(), channel_type: "whatsapp", is_portal: false, unread: false, needs_reply: true, client_id: null });
    expect(c.portalClientId).toBeUndefined();
    expect(c.unread).toBe(true);
  });

  it("carries the deal an 'interested' last message is about, and the assignee", () => {
    const c = toUiConversation(
      portalItem({
        last_message: { text: "Interested in deal: Cyprus (Paphos)", direction: "inbound", created_at: "2026-03-10T10:00:00Z", deal_id: "deal-1" },
        assigned_user: { id: "u1", name: "Sam Agent" },
      }),
    );
    expect(c.messages[0].dealId).toBe("deal-1");
    expect(c.assignee).toBe("Sam Agent");
  });

  it("shows the email as the handle when the customer has no phone", () => {
    const c = toUiConversation(portalItem({ contact: { id: "x", name: "Ada", phone: null, email: "ada@example.com" } }));
    expect(c.contact.handle).toBe("ada@example.com");
    expect(c.contact.handleLabel).toBe("Email");
  });
});

describe("toUiMessage for a portal message", () => {
  const base: SsMessage = {
    id: "m1",
    conversation_id: "portal:x",
    direction: "outbound",
    message_type: "text",
    status: "delivered",
    created_at: "2026-03-10T10:00:00Z",
    sent_at: "2026-03-10T10:00:01Z",
    text: "On it",
    attachments: [],
    meta: { source: "travana-agent", agent: { name: "Sam Agent" } },
  };
  it("reads the staff author from the same meta as other channels", () => {
    const m = toUiMessage(base);
    expect(m.authorName).toBe("Sam Agent");
    expect(m.direction).toBe("outbound");
    expect(m.sentAt).toBe("2026-03-10T10:00:01Z");
  });
  it("carries deal_id for an interested message", () => {
    expect(toUiMessage({ ...base, direction: "inbound", meta: null, deal_id: "deal-1" }).dealId).toBe("deal-1");
    expect(toUiMessage({ ...base, deal_id: null }).dealId).toBeUndefined();
  });
});

describe("conversationActivityAt", () => {
  it("is the newer of last_message and last_message_at", () => {
    const at = conversationActivityAt({
      id: "c",
      tenant_id: "t",
      channel_id: "ch",
      status: "open",
      created_at: "2026-03-01T00:00:00Z",
      last_message_at: "2026-03-10T10:00:00Z",
      last_message: { text: "x", created_at: "2026-03-11T10:00:00Z" },
    });
    expect(at).toBe("2026-03-11T10:00:00Z");
  });
});
