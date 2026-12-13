import { describe, expect, it } from "vitest";
import { AUTOMATIC_SCOPES, channelCopy, channelInitials, connectNote, initialsOf, joinNames } from "./channel-copy";

describe("initialsOf", () => {
  it("two letters for one word, first letters of the first two words otherwise", () => {
    expect(initialsOf("WhatsApp")).toBe("WH");
    expect(initialsOf("Facebook Messenger")).toBe("FM");
    expect(initialsOf("")).toBe("?");
    expect(channelInitials("instagram")).toBe("IN");
    expect(channelInitials("messenger")).toBe("FM");
  });
});

describe("joinNames", () => {
  it("reads as a sentence", () => {
    expect(joinNames([])).toBe("");
    expect(joinNames(["WhatsApp"])).toBe("WhatsApp");
    expect(joinNames(["WhatsApp", "Instagram"])).toBe("WhatsApp and Instagram");
    expect(joinNames(["WhatsApp", "Facebook Messenger", "Instagram", "Telegram"])).toBe("WhatsApp, Facebook Messenger, Instagram and Telegram");
  });
});

describe("channelCopy", () => {
  it("keeps the design's colours and only the scopes the inbox and quote sending really support", () => {
    expect(channelCopy("whatsapp").colour).toBe("#047857");
    expect(channelCopy("messenger").colour).toBe("#1D4ED8");
    expect(channelCopy("instagram").colour).toBe("#BE185D");
    expect(channelCopy("telegram").colour).toBe("#0E7490");
    expect(channelCopy("whatsapp").scopes).toEqual(["Two-way chats", "Balance reminders", "Departure reminders", "Send quote links"]);
    // Quote links go out by WhatsApp or text message only, so no other channel promises them.
    for (const t of ["messenger", "instagram", "telegram"]) expect(channelCopy(t).scopes).not.toContain("Send quote links");
    expect([...AUTOMATIC_SCOPES].every((s) => channelCopy("whatsapp").scopes.includes(s))).toBe(true);
  });
  it("describes only what is true", () => {
    expect(channelCopy("whatsapp").description).toBe("Chat with clients on WhatsApp and send automatic reminders. Every chat is saved against the client.");
    expect(channelCopy("instagram").description).toBe("Reply to Instagram direct messages from Travana.");
  });
  it("the connect note names a bot token for Telegram only", () => {
    expect(connectNote("telegram")).toBe("You'll finish connecting on a secure page in a new window. Travana never sees your bot token.");
    for (const t of ["whatsapp", "messenger", "instagram"]) {
      expect(connectNote(t)).toBe("You'll finish connecting on a secure page in a new window and pick the account to connect. Travana never sees your password.");
    }
  });
  it("is case-insensitive and has a neutral fallback", () => {
    expect(channelCopy("WhatsApp").colour).toBe("#047857");
    expect(channelCopy("viber").colour).toBe("#4B5563");
  });
});
