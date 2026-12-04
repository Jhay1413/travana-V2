import { describe, it, expect, vi, beforeEach } from "vitest";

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
vi.mock("../notification/notification.service", () => ({
  notificationService: { create: vi.fn(), publishCreated: vi.fn() },
}));
vi.mock("../../../services/portal-chat-bridge", () => ({
  bridgeAgentReplyToPortal: vi.fn(),
  isPortalSender: vi.fn(() => false),
}));

vi.mock("../portal-inbox/portal-inbox.service", () => ({ portalInboxService: { recordLiveChatReply: vi.fn(), notificationLinks: vi.fn() } }));

import { chatService } from "./chat.service";
import { chatRepository } from "./chat.repository";
import { notificationService } from "../notification/notification.service";
import { bridgeAgentReplyToPortal, isPortalSender } from "../../../services/portal-chat-bridge";
import { portalInboxService } from "../portal-inbox/portal-inbox.service";

const viewer = (userId: string, roles: string[] = ["agent"]) => ({ userId, orgId: "org-a", roles });
const stored = () => vi.mocked(chatRepository.createMessage).mock.calls[0][0].content;

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(chatRepository.isParticipant).mockResolvedValue(true);
  vi.mocked(chatRepository.createMessage).mockResolvedValue({} as never);
  vi.mocked(chatRepository.findParticipantsByConversation).mockResolvedValue([]);
  vi.mocked(chatRepository.findPortalLink).mockResolvedValue(undefined);
});

describe("chatService.sendMessage sanitising", () => {
  it("strips script, onerror and javascript: URLs", async () => {
    await chatService.sendMessage(
      "c1",
      viewer("u1"),
      '<p>hi</p><script>alert(1)</script><img src=x onerror="alert(1)"><a href="javascript:alert(1)">x</a>',
    );
    expect(stored()).not.toMatch(/script|onerror|javascript:|<img/i);
    expect(stored()).toContain("<p>hi</p>");
  });

  it("keeps b/i/ul/a with https", async () => {
    await chatService.sendMessage("c1", viewer("u1"), '<b>b</b><i>i</i><ul><li>x</li></ul><a href="https://x.com">l</a>');
    expect(stored()).toContain("<b>b</b>");
    expect(stored()).toContain("<i>i</i>");
    expect(stored()).toContain("<ul><li>x</li></ul>");
    expect(stored()).toContain('href="https://x.com"');
  });

  it("escapes a bare <", async () => {
    await chatService.sendMessage("c1", viewer("u1"), "a < b");
    expect(stored()).toBe("a &lt; b");
  });

  it("rejects a message that is empty after sanitising", async () => {
    await expect(chatService.sendMessage("c1", viewer("u1"), "<script>x</script>")).rejects.toThrow("Message cannot be empty");
    expect(chatRepository.createMessage).not.toHaveBeenCalled();
  });

  it("allows an empty body when a file is attached", async () => {
    await chatService.sendMessage("c1", viewer("u1"), "", { fileUrl: "/f", fileName: "f", fileType: "t", fileSize: 1 });
    expect(stored()).toBe("");
  });
});

describe("chatService.sendMessage notifications", () => {
  it("notifies the other participants through the notification service", async () => {
    vi.mocked(chatRepository.findParticipantsByConversation).mockResolvedValue([
      { userId: "u1", userName: "Sender" },
      { userId: "u2", userName: "Other" },
    ] as never);
    await chatService.sendMessage("c1", viewer("u1"), "hello");
    expect(notificationService.create).toHaveBeenCalledTimes(1);
    expect(notificationService.create).toHaveBeenCalledWith(expect.objectContaining({ userId: "u2", type: "chat_message" }));
  });
});

describe("chatService.sendMessage: a staff reply in a customer's portal chat refreshes the Inbox", () => {
  const flush = () => new Promise((r) => setTimeout(r, 0));

  it("after the portal bridge has written the customer's message, marks the Inbox conversation answered", async () => {
    const order: string[] = [];
    vi.mocked(bridgeAgentReplyToPortal).mockImplementation(async () => {
      order.push("bridge");
      return true;
    });
    vi.mocked(portalInboxService.recordLiveChatReply).mockImplementation(async () => void order.push("inbox"));
    await chatService.sendMessage("c1", viewer("u1"), "<p>On it</p>");
    await flush();
    expect(order).toEqual(["bridge", "inbox"]);
    expect(portalInboxService.recordLiveChatReply).toHaveBeenCalledWith("c1");
  });

  it("a bridge that did NOT write the portal row (not a portal chat, empty reply, or a failure) never marks anything answered", async () => {
    vi.mocked(bridgeAgentReplyToPortal).mockResolvedValue(false);
    await chatService.sendMessage("c1", viewer("u1"), "hello");
    await flush();
    expect(bridgeAgentReplyToPortal).toHaveBeenCalledTimes(1);
    expect(portalInboxService.recordLiveChatReply).not.toHaveBeenCalled();
  });

  it("does not run for the customer's own portal sender", async () => {
    vi.mocked(isPortalSender).mockReturnValueOnce(true);
    await chatService.sendMessage("c1", viewer("portal-client:x"), "hi");
    await flush();
    expect(bridgeAgentReplyToPortal).not.toHaveBeenCalled();
    expect(portalInboxService.recordLiveChatReply).not.toHaveBeenCalled();
  });

  it("a failing Inbox update is logged as an error and never fails the staff member's send", async () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => undefined);
    vi.mocked(bridgeAgentReplyToPortal).mockResolvedValue(true);
    vi.mocked(portalInboxService.recordLiveChatReply).mockRejectedValueOnce(new Error("db down"));
    await expect(chatService.sendMessage("c1", viewer("u1"), "hello")).resolves.toBeDefined();
    await flush();
    expect(errorSpy).toHaveBeenCalledTimes(1);
    errorSpy.mockRestore();
  });
});

describe("chatService sanitising on read", () => {
  const dirty = '<p>a &amp; b</p><script>x</script><img src=x onerror="y">';

  it("cleans message content in getMessages and keeps order", async () => {
    vi.mocked(chatRepository.updateLastRead).mockResolvedValue(undefined as never);
    vi.mocked(chatRepository.findMessagesByConversation).mockResolvedValue([
      { id: "2", content: dirty },
      { id: "1", content: "plain &amp; ok" },
    ] as never);
    const out = await chatService.getMessages("c1", viewer("u1"));
    expect(out.map((m) => m.id)).toEqual(["1", "2"]);
    expect(out[0].content).toBe("plain &amp; ok");
    expect(out[1].content).toBe("<p>a &amp; b</p>");
  });

  it("cleans lastMessage content in getConversations", async () => {
    vi.mocked(chatRepository.findConversationsByUserId).mockResolvedValue([{ id: "c1" }, { id: "c2" }] as never);
    vi.mocked(chatRepository.getUnreadCounts).mockResolvedValue([]);
    vi.mocked(chatRepository.getLastMessages).mockResolvedValue([{ conversation_id: "c1", content: dirty }] as never);
    const out = await chatService.getConversations(viewer("u1"));
    expect(out[0].lastMessage?.content).toBe("<p>a &amp; b</p>");
    expect(out[1].lastMessage).toBeNull();
  });
});
