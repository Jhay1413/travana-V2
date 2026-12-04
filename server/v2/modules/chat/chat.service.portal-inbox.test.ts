import { beforeEach, describe, expect, it, vi } from "vitest";

// Customer portal chats are answered in the Inbox. Live Chat hides them from everyone who can open the Inbox (list and
// unread counts), refuses by-id calls on them with a 409 that carries the Inbox target (only after the participant
// check), and sends Inbox users' notifications to the Inbox. Homeworkers and referral agents keep Live Chat as before.

vi.mock("./chat.repository", () => ({
  chatRepository: {
    isParticipant: vi.fn(),
    createMessage: vi.fn(),
    findParticipantsByConversation: vi.fn(),
    updateLastRead: vi.fn(),
    findMessagesByConversation: vi.fn(),
    findConversationsByUserId: vi.fn(),
    getUnreadCounts: vi.fn(),
    getLastMessages: vi.fn(),
    findPortalLink: vi.fn(),
  },
}));
vi.mock("../notification/notification.service", () => ({ notificationService: { create: vi.fn(), publishCreated: vi.fn() } }));
vi.mock("../../../services/portal-chat-bridge", () => ({ bridgeAgentReplyToPortal: vi.fn(async () => false), isPortalSender: vi.fn(() => false) }));
vi.mock("../portal-inbox/portal-inbox.service", () => ({ portalInboxService: { recordLiveChatReply: vi.fn(), notificationLinks: vi.fn() } }));

import { chatService } from "./chat.service";
import { chatRepository } from "./chat.repository";
import { notificationService } from "../notification/notification.service";
import { portalInboxService } from "../portal-inbox/portal-inbox.service";
import { PORTAL_CHAT_MOVED_CODE } from "./chat.types";

const repo = vi.mocked(chatRepository);
const CLIENT = "11111111-1111-4111-8111-111111111111";
const ORG = "org-a";
const viewer = (roles: string[], over: { userId?: string; orgId?: string } = {}) => ({ userId: over.userId ?? "u1", orgId: over.orgId ?? ORG, roles });
const INBOX_USER = viewer(["agent"]);
const ADMIN_AGENT = viewer(["org_admin", "agent"]);
const HOMEWORKER = viewer(["homeworker"]);
const REFERRAL = viewer(["referral_agent"]);
const AGENT_AND_HOMEWORKER = viewer(["agent", "homeworker"]);

const staffChat = { id: "staff-1", type: "direct", portalClientId: null, portalClientName: null };
const portalChat = { id: "portal-1", type: "group", portalClientId: CLIENT, portalClientName: "Sam Traveller" };

beforeEach(() => {
  vi.resetAllMocks();
  repo.isParticipant.mockResolvedValue(true);
  repo.createMessage.mockResolvedValue({} as never);
  repo.findParticipantsByConversation.mockResolvedValue([]);
  repo.findMessagesByConversation.mockResolvedValue([]);
  repo.findPortalLink.mockResolvedValue(undefined);
  repo.getUnreadCounts.mockResolvedValue([
    { conversation_id: "staff-1", unread_count: 2 },
    { conversation_id: "portal-1", unread_count: 5 },
  ]);
  repo.getLastMessages.mockResolvedValue([]);
  repo.findConversationsByUserId.mockResolvedValue([staffChat, portalChat] as never);
});

describe("Live Chat list and unread counts", () => {
  it("an Inbox user sees staff chats only: the portal chat and its unread count are gone", async () => {
    for (const v of [INBOX_USER, ADMIN_AGENT]) {
      const out = await chatService.getConversations(v);
      expect(out.map((c) => c.id)).toEqual(["staff-1"]);
      expect(out[0].unreadCount).toBe(2);
      // Nothing is fetched for the hidden chat (no participants, no last message).
      expect(repo.findParticipantsByConversation).not.toHaveBeenCalledWith("portal-1");
    }
  });

  it("the total of unread across the list no longer includes portal chats for an Inbox user (no double count with the Inbox badge)", async () => {
    const out = await chatService.getConversations(INBOX_USER);
    expect(out.reduce((n, c) => n + c.unreadCount, 0)).toBe(2);
  });

  it("a homeworker, a referral agent, or anyone holding either role still sees the portal chat with its unread count", async () => {
    for (const v of [HOMEWORKER, REFERRAL, AGENT_AND_HOMEWORKER]) {
      const out = await chatService.getConversations(v);
      expect(out.map((c) => c.id)).toEqual(["staff-1", "portal-1"]);
      expect(out.find((c) => c.id === "portal-1")?.unreadCount).toBe(5);
    }
  });
});

describe("by-id Live Chat calls on a portal chat", () => {
  beforeEach(() => {
    repo.findPortalLink.mockResolvedValue({ portalClientId: CLIENT, orgId: ORG });
  });

  const moved = { statusCode: 409, code: PORTAL_CHAT_MOVED_CODE, details: { inboxConversationId: `portal:${CLIENT}` } };

  it("a participating Inbox user gets 409 with the Inbox target on read, send and mark-read, and nothing is read or written", async () => {
    await expect(chatService.getMessages("portal-1", INBOX_USER)).rejects.toMatchObject(moved);
    await expect(chatService.sendMessage("portal-1", INBOX_USER, "hello")).rejects.toMatchObject(moved);
    await expect(chatService.markRead("portal-1", INBOX_USER)).rejects.toMatchObject(moved);
    expect(repo.findMessagesByConversation).not.toHaveBeenCalled();
    expect(repo.updateLastRead).not.toHaveBeenCalled();
    expect(repo.createMessage).not.toHaveBeenCalled();
    expect(notificationService.create).not.toHaveBeenCalled();
  });

  it("a NON-participant gets today's 403 and the portal lookup never runs (nothing leaks)", async () => {
    repo.isParticipant.mockResolvedValue(false);
    for (const call of [
      () => chatService.getMessages("portal-1", INBOX_USER),
      () => chatService.sendMessage("portal-1", INBOX_USER, "hello"),
      () => chatService.markRead("portal-1", INBOX_USER),
    ]) {
      await expect(call()).rejects.toMatchObject({ statusCode: 403 });
    }
    expect(repo.findPortalLink).not.toHaveBeenCalled();
  });

  it("a participant whose agency is not the client's agency gets 403, never the client id", async () => {
    repo.findPortalLink.mockResolvedValue({ portalClientId: CLIENT, orgId: "org-other" });
    const error = await chatService.getMessages("portal-1", INBOX_USER).catch((e: unknown) => e);
    expect(error).toMatchObject({ statusCode: 403 });
    expect(JSON.stringify(error)).not.toContain(CLIENT);
    // A caller with no agency (platform admin outside one) and a client with none fail closed the same way.
    await expect(chatService.getMessages("portal-1", viewer(["platform_admin"], { orgId: "" }))).rejects.toMatchObject({ statusCode: 403 });
    repo.findPortalLink.mockResolvedValue({ portalClientId: CLIENT, orgId: null });
    await expect(chatService.getMessages("portal-1", INBOX_USER)).rejects.toMatchObject({ statusCode: 403 });
  });

  it("a homeworker / referral agent is served exactly as today (read, send, mark read)", async () => {
    for (const v of [HOMEWORKER, REFERRAL]) {
      repo.findMessagesByConversation.mockResolvedValue([{ id: "m1", content: "hi" }] as never);
      expect(await chatService.getMessages("portal-1", v)).toHaveLength(1);
      await chatService.sendMessage("portal-1", v, "hello");
      await chatService.markRead("portal-1", v);
    }
    expect(repo.createMessage).toHaveBeenCalledTimes(2);
  });

  it("staff-to-staff chats are untouched for an Inbox user", async () => {
    repo.findPortalLink.mockResolvedValue(undefined);
    await expect(chatService.getMessages("staff-1", INBOX_USER)).resolves.toEqual([]);
    await chatService.sendMessage("staff-1", INBOX_USER, "hello");
    await chatService.markRead("staff-1", INBOX_USER);
    expect(repo.createMessage).toHaveBeenCalledTimes(1);
    expect(repo.updateLastRead).toHaveBeenCalledTimes(2);
  });
});

describe("notifications created for a Live Chat message", () => {
  const people = [
    { userId: "u1", userName: "Sender" },
    { userId: "agent-2", userName: "Agent Two" },
    { userId: "hw-1", userName: "Hanna" },
  ];
  const linkOf = (userId: string) =>
    vi.mocked(notificationService.create).mock.calls.map(([n]) => n).find((n) => n.userId === userId)?.link;

  it("in a portal chat, each recipient's link comes from the portal-inbox helper (Inbox link, or /chat for a homeworker)", async () => {
    repo.findPortalLink.mockResolvedValue({ portalClientId: CLIENT, orgId: ORG });
    repo.findParticipantsByConversation.mockResolvedValue(people as never);
    vi.mocked(portalInboxService.notificationLinks).mockResolvedValue(
      new Map([
        ["agent-2", `/conversations?conversation=portal%3A${CLIENT}`],
        ["hw-1", "/chat?conversation=portal-1"],
      ]),
    );
    await chatService.sendMessage("portal-1", HOMEWORKER, "hello");
    expect(portalInboxService.notificationLinks).toHaveBeenCalledWith(ORG, CLIENT, "portal-1", ["agent-2", "hw-1"]);
    expect(linkOf("agent-2")).toBe(`/conversations?conversation=portal%3A${CLIENT}`);
    expect(linkOf("hw-1")).toBe("/chat?conversation=portal-1");
  });

  it("in a staff-to-staff chat every link stays /chat and the portal helper is not used", async () => {
    repo.findParticipantsByConversation.mockResolvedValue(people as never);
    await chatService.sendMessage("staff-1", INBOX_USER, "hello");
    expect(portalInboxService.notificationLinks).not.toHaveBeenCalled();
    expect(linkOf("agent-2")).toBe("/chat?conversation=staff-1");
    expect(linkOf("hw-1")).toBe("/chat?conversation=staff-1");
  });

  it("a failed portal lookup while building notifications never stops the send or the customer relay (links fall back to /chat)", async () => {
    repo.findPortalLink.mockRejectedValue(new Error("db down"));
    repo.findParticipantsByConversation.mockResolvedValue(people as never);
    // A homeworker skips the by-id guard, so the only lookup here is the notification one.
    await expect(chatService.sendMessage("portal-1", HOMEWORKER, "hello")).resolves.toBeDefined();
    expect(linkOf("agent-2")).toBe("/chat?conversation=portal-1");
  });

  it("the by-id guard FAILS CLOSED: if the portal lookup fails for an Inbox user, nothing is written", async () => {
    repo.findPortalLink.mockRejectedValue(new Error("db down"));
    await expect(chatService.sendMessage("portal-1", INBOX_USER, "hello")).rejects.toThrow("db down");
    expect(repo.createMessage).not.toHaveBeenCalled();
  });
});
