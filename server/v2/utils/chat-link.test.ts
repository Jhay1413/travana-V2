import { describe, expect, it } from "vitest";
import { chatConversationLink, portalInboxLink } from "./chat-link";

describe("portalInboxLink", () => {
  it("opens the Inbox on the portal conversation, with the colon encoded like the client's own deep links", () => {
    expect(portalInboxLink("11111111-1111-4111-8111-111111111111")).toBe(
      "/conversations?conversation=portal%3A11111111-1111-4111-8111-111111111111",
    );
  });
});

describe("chatConversationLink", () => {
  it("opens the Chat page on the conversation", () => {
    expect(chatConversationLink("abc-123")).toBe("/chat?conversation=abc-123");
  });

  it("encodes the id", () => {
    expect(chatConversationLink("a b&c")).toBe("/chat?conversation=a%20b%26c");
  });
});
