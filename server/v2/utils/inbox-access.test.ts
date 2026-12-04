import { describe, expect, it } from "vitest";
import { canOpenInbox, liveChatShowsPortalChats } from "./inbox-access";

describe("canOpenInbox", () => {
  it("every staff role except homeworker and referral agent can open it", () => {
    for (const role of ["org_admin", "branch_manager", "agent", "social_media_manager", "platform_admin"]) {
      expect(canOpenInbox([role])).toBe(true);
    }
  });

  it("a homeworker or referral agent cannot, even alongside another role (the full union counts)", () => {
    expect(canOpenInbox(["homeworker"])).toBe(false);
    expect(canOpenInbox(["referral_agent"])).toBe(false);
    expect(canOpenInbox(["agent", "homeworker"])).toBe(false);
  });
});

describe("liveChatShowsPortalChats (the one Live Chat exception)", () => {
  it("is the exact opposite of canOpenInbox: only people without the Inbox keep portal chats on Live Chat", () => {
    expect(liveChatShowsPortalChats(["agent"])).toBe(false);
    expect(liveChatShowsPortalChats(["org_admin", "agent"])).toBe(false);
    expect(liveChatShowsPortalChats(["homeworker"])).toBe(true);
    expect(liveChatShowsPortalChats(["referral_agent"])).toBe(true);
    expect(liveChatShowsPortalChats(["agent", "homeworker"])).toBe(true);
  });
});
