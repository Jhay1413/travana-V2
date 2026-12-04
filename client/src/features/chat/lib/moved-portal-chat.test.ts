import { describe, expect, it } from "vitest";
import { PORTAL_CHAT_MOVED_CODE, inboxHrefForMovedChat, shouldRetryChatQuery } from "./moved-portal-chat";

const CLIENT = "11111111-1111-4111-8111-111111111111";
// The shape the axios response interceptor rejects with (client/src/api/client/interceptors.ts).
const moved = (over: Record<string, unknown> = {}) => ({
  status: 409,
  code: PORTAL_CHAT_MOVED_CODE,
  data: { inboxConversationId: `portal:${CLIENT}` },
  ...over,
});

describe("inboxHrefForMovedChat", () => {
  it("turns the server's 409 into the Inbox conversation link, with the colon encoded like every Inbox deep link", () => {
    expect(inboxHrefForMovedChat(moved())).toBe(`/conversations?conversation=portal%3A${CLIENT}`);
  });

  it("is null for any other error, status, code or target (a plain failure must never redirect)", () => {
    for (const bad of [
      null,
      undefined,
      "boom",
      new Error("x"),
      moved({ status: 403 }),
      moved({ status: 404 }),
      moved({ code: "SOMETHING_ELSE" }),
      moved({ data: {} }),
      moved({ data: null }),
      moved({ data: { inboxConversationId: "conv_123" } }),
      moved({ data: { inboxConversationId: "portal:nope" } }),
      moved({ data: { inboxConversationId: 5 } }),
    ]) {
      expect(inboxHrefForMovedChat(bad)).toBeNull();
    }
  });
});

describe("shouldRetryChatQuery", () => {
  it("never retries a moved chat, retries ordinary failures up to three times", () => {
    expect(shouldRetryChatQuery(0, moved())).toBe(false);
    expect(shouldRetryChatQuery(0, new Error("network"))).toBe(true);
    expect(shouldRetryChatQuery(2, new Error("network"))).toBe(true);
    expect(shouldRetryChatQuery(3, new Error("network"))).toBe(false);
  });
});
