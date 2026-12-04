import { describe, expect, it } from "vitest";
import { PORTAL_MESSAGE_MAX_LENGTH } from "../portal/portal.validator";
import {
  assignPortalConversationValidator,
  listPortalConversationsQueryValidator,
  listPortalMessagesValidator,
  parseListQuery,
  parseMessagesQuery,
  portalConversationIdParamValidator,
  replyPortalConversationValidator,
  setPortalConversationTypeValidator,
  snoozePortalConversationValidator,
} from "./portal-inbox.validator";

const CLIENT = "11111111-1111-4111-8111-111111111111";
const params = { conversation_id: `portal:${CLIENT}` };

describe("conversation id param", () => {
  it("accepts portal:<uuid> only", () => {
    expect(portalConversationIdParamValidator.safeParse({ params }).success).toBe(true);
    for (const bad of [CLIENT, "portal:", "portal:abc", `portal:${CLIENT}x`, "conv_123", ""]) {
      expect(portalConversationIdParamValidator.safeParse({ params: { conversation_id: bad } }).success).toBe(false);
    }
  });
});

describe("list query", () => {
  it("accepts an empty query and applies the defaults", () => {
    expect(listPortalConversationsQueryValidator.safeParse({ query: {} }).success).toBe(true);
    expect(parseListQuery({})).toEqual({ page: 1, pageSize: 30, status: undefined, assignedTo: undefined, unread: undefined, search: undefined, clientId: undefined });
  });

  it("reads both spellings, coerces numbers and booleans, and maps the Inbox's 'closed' tab to done", () => {
    const query = { page: "2", page_size: "50", status: "closed", assigned_to: "me", unread: "true", search: "  sam ", client_id: CLIENT.toUpperCase() };
    expect(listPortalConversationsQueryValidator.safeParse({ query }).success).toBe(true);
    expect(parseListQuery(query)).toEqual({ page: 2, pageSize: 50, status: "done", assignedTo: "me", unread: true, search: "sam", clientId: CLIENT });
    expect(parseListQuery({ pageSize: "10", assignedTo: "u1", unread: "false", clientId: CLIENT })).toMatchObject({ pageSize: 10, assignedTo: "u1", unread: false, clientId: CLIENT });
  });

  it("rejects an unknown status, a page size over 100, a page of 0, an over-long search and a malformed client id", () => {
    for (const query of [{ status: "archived" }, { page_size: "101" }, { page: "0" }, { search: "x".repeat(201) }, { client_id: "nope" }, { unread: "maybe" }]) {
      expect(listPortalConversationsQueryValidator.safeParse({ query }).success).toBe(false);
    }
  });
});

describe("messages query", () => {
  it("defaults to 50, accepts limit and a before id, rejects the rest", () => {
    expect(parseMessagesQuery({})).toEqual({ limit: 50, before: undefined });
    const before = "22222222-2222-4222-8222-222222222222";
    expect(listPortalMessagesValidator.safeParse({ params, query: { limit: "20", before } }).success).toBe(true);
    expect(parseMessagesQuery({ limit: "20", before })).toEqual({ limit: 20, before });
    for (const query of [{ limit: "0" }, { limit: "101" }, { before: "not-an-id" }]) {
      expect(listPortalMessagesValidator.safeParse({ params, query }).success).toBe(false);
    }
  });
});

describe("reply body", () => {
  it("accepts text up to the portal's own limit, trimmed", () => {
    expect(replyPortalConversationValidator.safeParse({ params, body: { text: "  hi  " } }).success).toBe(true);
    expect(replyPortalConversationValidator.safeParse({ params, body: { text: "x".repeat(PORTAL_MESSAGE_MAX_LENGTH) } }).success).toBe(true);
  });
  it("rejects empty, whitespace-only, over-long and non-string text", () => {
    for (const body of [{}, { text: "" }, { text: "   " }, { text: "x".repeat(PORTAL_MESSAGE_MAX_LENGTH + 1) }, { text: 5 }]) {
      expect(replyPortalConversationValidator.safeParse({ params, body }).success).toBe(false);
    }
  });
  it("rejects a malformed conversation id", () => {
    expect(replyPortalConversationValidator.safeParse({ params: { conversation_id: "x" }, body: { text: "hi" } }).success).toBe(false);
  });
});

describe("assign / snooze / type", () => {
  it("assign needs a user id", () => {
    expect(assignPortalConversationValidator.safeParse({ params: { ...params, user_id: "u1" } }).success).toBe(true);
    expect(assignPortalConversationValidator.safeParse({ params: { ...params, user_id: "" } }).success).toBe(false);
  });
  it("snooze needs an ISO date-time", () => {
    expect(snoozePortalConversationValidator.safeParse({ params, body: { snoozed_until: "2026-12-05T09:00:00.000Z" } }).success).toBe(true);
    expect(snoozePortalConversationValidator.safeParse({ params, body: { snoozed_until: "2026-12-05T09:00:00+01:00" } }).success).toBe(true);
    for (const body of [{}, { snoozed_until: "tomorrow" }, { snoozed_until: "2026-12-05" }, { snoozed_until: 5 }]) {
      expect(snoozePortalConversationValidator.safeParse({ params, body }).success).toBe(false);
    }
  });
  it("type is sales, admin, empty or null; anything else is refused", () => {
    for (const conversation_type of ["sales", "admin", "", null]) {
      expect(setPortalConversationTypeValidator.safeParse({ params, body: { conversation_type } }).success).toBe(true);
    }
    for (const body of [{ conversation_type: "support" }, {}, { conversation_type: 1 }]) {
      expect(setPortalConversationTypeValidator.safeParse({ params, body }).success).toBe(false);
    }
  });
});
