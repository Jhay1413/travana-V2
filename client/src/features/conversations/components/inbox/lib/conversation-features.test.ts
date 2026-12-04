import { describe, expect, it } from "vitest";
import { conversationFeatures } from "./conversation-features";

describe("conversationFeatures", () => {
  it("turns every SendSeven-only feature off for a portal conversation", () => {
    const f = conversationFeatures({ id: "portal:0b7c9e66-7425-40de-944b-e07fc1f90ae7", channel: "portal" });
    expect(f).toEqual({
      attachments: false,
      internalNotes: false,
      whatsappWindow: false,
      lunaSuggestions: false,
      lunaAutoReply: false,
      tags: false,
      mergeAndSwitchChannel: false,
      createEnquiryFromChat: false,
      contactLink: false,
      typingIndicator: false,
    });
  });

  it("decides by the id as well as the channel", () => {
    expect(conversationFeatures({ id: "portal:abc", channel: "sms" }).attachments).toBe(false);
    expect(conversationFeatures({ id: "x", channel: "portal" }).internalNotes).toBe(false);
  });

  it("leaves every feature on for the other channels", () => {
    for (const channel of ["whatsapp", "messenger", "instagram", "email", "sms"] as const) {
      expect(Object.values(conversationFeatures({ id: "7c9e6679", channel })).every(Boolean)).toBe(true);
    }
  });

  it("defaults to everything on when there is no conversation", () => {
    expect(conversationFeatures(null).attachments).toBe(true);
  });
});
