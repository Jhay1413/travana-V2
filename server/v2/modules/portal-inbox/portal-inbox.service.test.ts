import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("./portal-inbox.repository", () => ({
  portalInboxRepository: {
    list: vi.fn(),
    findOne: vi.fn(),
    findLastMessages: vi.fn(),
    listMessages: vi.fn(),
    insertAgentMessage: vi.fn(),
    applyState: vi.fn(),
    findClientOrgId: vi.fn(),
    findActiveOrgMember: vi.fn(),
    badgeCounts: vi.fn(),
    findLiveChatConversationId: vi.fn(),
    findPortalClientForLiveChat: vi.fn(),
    insertLiveChatMessage: vi.fn(),
  },
}));
vi.mock("../../realtime/realtime.service", () => ({ realtimeService: { publish: vi.fn() } }));
vi.mock("../notification/push-notification.service", () => ({ pushNotificationService: { sendToClient: vi.fn() } }));
vi.mock("../user/user.repository", () => ({ userRepository: { findRoleAndNameById: vi.fn() } }));
vi.mock("../user-org-roles/user-org-roles.repository", () => ({
  userOrgRolesRepository: { findRolesByUserAndOrg: vi.fn(), findHomeworkerUserIds: vi.fn(), findReferralAgentUserIds: vi.fn() },
}));

import { AppError } from "../../utils/error-handler";
import { realtimeService } from "../../realtime/realtime.service";
import { pushNotificationService } from "../notification/push-notification.service";
import { userRepository } from "../user/user.repository";
import { userOrgRolesRepository } from "../user-org-roles/user-org-roles.repository";
import { portalInboxRepository } from "./portal-inbox.repository";
import { portalInboxService } from "./portal-inbox.service";
import type { PortalConversationRow } from "./portal-inbox.types";

const repo = vi.mocked(portalInboxRepository);
const publish = vi.mocked(realtimeService.publish);

const ORG = "org-a";
const CLIENT = "11111111-1111-4111-8111-111111111111";
const OTHER_CLIENT = "22222222-2222-4222-8222-222222222222";
const CONV = `portal:${CLIENT}`;
const ME = "user-me";
const DAY = 24 * 60 * 60 * 1000;

const row = (over: Partial<PortalConversationRow> = {}): PortalConversationRow => ({
  clientId: CLIENT,
  orgId: ORG,
  firstName: "Sam",
  surname: "Traveller",
  phone: "07700900000",
  email: "sam@example.com",
  firstMessageAt: new Date("2026-12-01T09:00:00Z"),
  lastMessageAt: new Date("2026-12-03T09:00:00Z"),
  lastCustomerAt: new Date("2026-12-03T09:00:00Z"),
  lastAgentAt: null,
  unreadCount: 1,
  status: null,
  snoozedUntil: null,
  assignedUserId: null,
  assigneeName: null,
  conversationType: null,
  staffLastReadAt: null,
  stateUpdatedAt: null,
  ...over,
});

beforeEach(() => {
  vi.resetAllMocks();
  repo.findOne.mockResolvedValue(row());
  repo.findLastMessages.mockResolvedValue(new Map());
  repo.applyState.mockResolvedValue(undefined);
});

describe("org isolation (every operation)", () => {
  it("another agency's portal id is a 404 and nothing is written or published", async () => {
    repo.findOne.mockResolvedValue(null); // the repository scopes by the CALLER's org: not found there
    const calls: Array<() => Promise<unknown>> = [
      () => portalInboxService.getConversation(ORG, `portal:${OTHER_CLIENT}`),
      () => portalInboxService.listMessages(ORG, `portal:${OTHER_CLIENT}`, 20),
      () => portalInboxService.reply(ORG, ME, `portal:${OTHER_CLIENT}`, "hi"),
      () => portalInboxService.markRead(ORG, `portal:${OTHER_CLIENT}`),
      () => portalInboxService.markUnread(ORG, `portal:${OTHER_CLIENT}`),
      () => portalInboxService.assign(ORG, `portal:${OTHER_CLIENT}`, "u2"),
      () => portalInboxService.unassign(ORG, `portal:${OTHER_CLIENT}`),
      () => portalInboxService.snooze(ORG, `portal:${OTHER_CLIENT}`, new Date(Date.now() + DAY)),
      () => portalInboxService.unsnooze(ORG, `portal:${OTHER_CLIENT}`),
      () => portalInboxService.done(ORG, `portal:${OTHER_CLIENT}`),
      () => portalInboxService.reopen(ORG, `portal:${OTHER_CLIENT}`),
      () => portalInboxService.setType(ORG, `portal:${OTHER_CLIENT}`, "sales"),
    ];
    for (const call of calls) await expect(call()).rejects.toMatchObject({ statusCode: 404 });
    expect(repo.findOne).toHaveBeenCalledWith(ORG, OTHER_CLIENT);
    expect(repo.applyState).not.toHaveBeenCalled();
    expect(repo.insertAgentMessage).not.toHaveBeenCalled();
    expect(publish).not.toHaveBeenCalled();
  });

  it("a caller with no org (platform admin outside an agency) gets 404s, an empty list and zero counts, and no query runs", async () => {
    await expect(portalInboxService.getConversation("", CONV)).rejects.toMatchObject({ statusCode: 404 });
    await expect(portalInboxService.reply("", ME, CONV, "hi")).rejects.toMatchObject({ statusCode: 404 });
    await expect(portalInboxService.done("", CONV)).rejects.toMatchObject({ statusCode: 404 });
    const list = await portalInboxService.listConversations("", ME, { page: 1, pageSize: 30 });
    expect(list.items).toEqual([]);
    expect(list.pagination.total).toBe(0);
    const counts = await portalInboxService.badgeCounts("", ME);
    expect(counts).toMatchObject({ open_count: 0, snoozed_count: 0, unread_count: 0, total_unanswered: 0 });
    expect(repo.findOne).not.toHaveBeenCalled();
    expect(repo.list).not.toHaveBeenCalled();
    expect(repo.badgeCounts).not.toHaveBeenCalled();
  });

  it("a malformed id is a 404", async () => {
    await expect(portalInboxService.getConversation(ORG, "portal:nope")).rejects.toMatchObject({ statusCode: 404 });
    await expect(portalInboxService.getConversation(ORG, CLIENT)).rejects.toMatchObject({ statusCode: 404 });
  });
});

describe("listConversations", () => {
  it("passes the caller's org, user and filters to the repository and shapes the page", async () => {
    repo.list.mockResolvedValue({ rows: [row(), row({ clientId: OTHER_CLIENT })], total: 61 });
    repo.findLastMessages.mockResolvedValue(
      new Map([[CLIENT, { clientId: CLIENT, sender: "client", text: "Hi there", createdAt: new Date("2026-12-03T09:00:00Z") }]]),
    );
    const out = await portalInboxService.listConversations(ORG, ME, { page: 2, pageSize: 30, status: "open", assignedTo: "me", unread: true, search: "sam" });
    expect(repo.list).toHaveBeenCalledWith(ORG, expect.objectContaining({ status: "open", assignedTo: "me", unread: true, search: "sam" }), ME, expect.any(Date));
    expect(out.items.map((i) => i.id)).toEqual([CONV, `portal:${OTHER_CLIENT}`]);
    expect(out.items[0].last_message).toMatchObject({ text: "Hi there", direction: "inbound" });
    expect(out.items[1].last_message).toBeNull();
    expect(out.pagination).toMatchObject({ total: 61, page: 2, page_size: 30, total_pages: 3, has_next: true, has_prev: true });
  });

  it("the last page has no next, an empty result is one empty page", async () => {
    repo.list.mockResolvedValue({ rows: [], total: 0 });
    const out = await portalInboxService.listConversations(ORG, ME, { page: 1, pageSize: 30 });
    expect(out.pagination).toMatchObject({ total: 0, total_pages: 1, has_next: false, has_prev: false });
  });
});

describe("a conversation with no state row yet (lazy rows)", () => {
  it("lists as open, unassigned, not snoozed, and unread because the last message is the customer's", async () => {
    const dto = await portalInboxService.getConversation(ORG, CONV);
    expect(dto).toMatchObject({
      id: CONV,
      status: "open",
      assigned_user_id: null,
      assigned_user: null,
      conversation_type: null,
      snoozed_until: null,
      unread: true,
      unread_count: 1,
      needs_reply: true,
      is_portal: true,
      channel_type: "portal",
    });
  });
});

describe("listMessages", () => {
  it("is newest-first, hides the deal marker and exposes the deal id in its own field, with a cursor when there is more", async () => {
    const DEAL = "33333333-3333-4333-8333-333333333333";
    repo.listMessages.mockResolvedValue({
      rows: [
        { id: "m3", sender: "agent", agentId: "u1", agentName: "Ann", text: "On it", createdAt: new Date("2026-12-03T10:00:00Z") },
        { id: "m2", sender: "client", agentId: null, agentName: null, text: `❤️ Interested in deal: Cyprus Deal (Paphos) [deal:${DEAL}]`, createdAt: new Date("2026-12-03T09:00:00Z") },
      ],
      hasMore: true,
    });
    const out = await portalInboxService.listMessages(ORG, CONV, 2, "m9");
    expect(repo.listMessages).toHaveBeenCalledWith(CLIENT, 2, "m9");
    expect(out.items.map((m) => m.id)).toEqual(["m3", "m2"]);
    expect(out.items[0]).toMatchObject({ direction: "outbound", sender_name: "Ann", agent_id: "u1", meta: { source: "travana-agent", agent: { name: "Ann" } } });
    expect(out.items[1]).toMatchObject({ direction: "inbound", sender_name: "Sam Traveller", deal_id: DEAL, text: "❤️ Interested in deal: Cyprus Deal (Paphos)" });
    expect(JSON.stringify(out.items[1])).not.toContain("[deal:");
    expect(out.pagination).toEqual({ page_size: 2, has_more: true, next_cursor: "m2" });
  });

  it("no cursor on the last page", async () => {
    repo.listMessages.mockResolvedValue({ rows: [], hasMore: false });
    const out = await portalInboxService.listMessages(ORG, CONV, 50);
    expect(out.pagination).toEqual({ page_size: 50, has_more: false, next_cursor: null });
  });
});

describe("reply", () => {
  beforeEach(() => {
    vi.mocked(userRepository.findRoleAndNameById).mockResolvedValue({ name: "Ann Agent", role: "agent" });
    repo.insertAgentMessage.mockResolvedValue({ id: "new", sender: "agent", agentId: ME, agentName: "Ann Agent", text: "Hello Sam", createdAt: new Date("2026-12-04T10:00:00Z") });
    repo.findLiveChatConversationId.mockResolvedValue("chat-1");
    vi.mocked(pushNotificationService.sendToClient).mockResolvedValue(undefined);
  });

  it("writes the portal row ONCE, pushes to the customer, copies into Live Chat once, updates state and publishes message.sent", async () => {
    const out = await portalInboxService.reply(ORG, ME, CONV, "  Hello Sam  ");
    expect(repo.insertAgentMessage).toHaveBeenCalledTimes(1);
    expect(repo.insertAgentMessage).toHaveBeenCalledWith(CLIENT, ME, "Ann Agent", "Hello Sam");
    expect(pushNotificationService.sendToClient).toHaveBeenCalledWith(CLIENT, { title: "Message from Ann Agent", body: "Hello Sam", url: "/portal/messages" });
    expect(repo.insertLiveChatMessage).toHaveBeenCalledTimes(1);
    expect(repo.insertLiveChatMessage).toHaveBeenCalledWith("chat-1", ME, "Hello Sam");
    expect(repo.applyState).toHaveBeenCalledWith(ORG, CLIENT, { staffLastReadAt: "now", assignedUserIdIfUnassigned: ME, statusIfNew: "open" });
    expect(publish).toHaveBeenCalledWith(ORG, { type: "message.sent", conversationId: CONV });
    expect(out).toMatchObject({ id: "new", direction: "outbound", text: "Hello Sam", conversation_id: CONV });
  });

  it("the Live Chat copy is escaped text (a typed tag is shown, never run)", async () => {
    await portalInboxService.reply(ORG, ME, CONV, "a <b>x</b>\nb");
    expect(repo.insertLiveChatMessage).toHaveBeenCalledWith("chat-1", ME, "a &lt;b&gt;x&lt;/b&gt;<br>b");
  });

  it("no Live Chat thread: nothing is copied, the reply still succeeds", async () => {
    repo.findLiveChatConversationId.mockResolvedValue(null);
    await portalInboxService.reply(ORG, ME, CONV, "hi");
    expect(repo.insertLiveChatMessage).not.toHaveBeenCalled();
    expect(repo.insertAgentMessage).toHaveBeenCalledTimes(1);
  });

  it("a long push body is cut to 120 characters", async () => {
    await portalInboxService.reply(ORG, ME, CONV, "x".repeat(300));
    const body = vi.mocked(pushNotificationService.sendToClient).mock.calls[0][1].body;
    expect(body).toHaveLength(120);
    expect(body.endsWith("...")).toBe(true);
  });

  it("an unassigned conversation becomes the replier's; an assigned one is left alone", async () => {
    // The claim is decided inside the write (coalesce), so a concurrent assignment is never overwritten.
    await portalInboxService.reply(ORG, ME, CONV, "hi");
    expect(repo.applyState.mock.calls[0][2]).toMatchObject({ assignedUserIdIfUnassigned: ME });
    expect(repo.applyState.mock.calls[0][2]).not.toHaveProperty("assignedUserId");
  });

  it("a conversation Done by the no-row default stays Done when the reply creates its row", async () => {
    repo.findOne.mockResolvedValue(row({ status: "done" }));
    await portalInboxService.reply(ORG, ME, CONV, "hi");
    expect(repo.applyState.mock.calls[0][2]).toMatchObject({ statusIfNew: "done" });
  });

  it("replying reopens nothing: status and snooze are not in the state change", async () => {
    repo.findOne.mockResolvedValue(row({ status: "done" }));
    await portalInboxService.reply(ORG, ME, CONV, "hi");
    const patch = repo.applyState.mock.calls[0][2];
    expect(patch).not.toHaveProperty("status");
    expect(patch).not.toHaveProperty("snoozedUntil");
  });

  it("a failing push, Live Chat copy or state write is logged and never fails the saved reply", async () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => undefined);
    vi.mocked(pushNotificationService.sendToClient).mockRejectedValue(new Error("push down"));
    repo.insertLiveChatMessage.mockRejectedValue(new Error("chat down"));
    repo.applyState.mockRejectedValue(new Error("state down"));
    await expect(portalInboxService.reply(ORG, ME, CONV, "hi")).resolves.toMatchObject({ id: "new" });
    expect(errorSpy).toHaveBeenCalledTimes(3);
    errorSpy.mockRestore();
  });

  it("empty text is a 400 and writes nothing; no user is a 401", async () => {
    await expect(portalInboxService.reply(ORG, ME, CONV, "   ")).rejects.toMatchObject({ statusCode: 400 });
    await expect(portalInboxService.reply(ORG, null, CONV, "hi")).rejects.toMatchObject({ statusCode: 401 });
    expect(repo.insertAgentMessage).not.toHaveBeenCalled();
    expect(publish).not.toHaveBeenCalled();
  });

  it("a publish failure never fails the reply", async () => {
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    publish.mockImplementation(() => {
      throw new Error("bus down");
    });
    await expect(portalInboxService.reply(ORG, ME, CONV, "hi")).resolves.toMatchObject({ id: "new" });
    warnSpy.mockRestore();
  });
});

describe("read / unread", () => {
  it("mark read stamps staff_last_read_at with the database clock and publishes conversation.updated", async () => {
    await portalInboxService.markRead(ORG, CONV);
    expect(repo.applyState).toHaveBeenCalledWith(ORG, CLIENT, { statusIfNew: "open", staffLastReadAt: "now" });
    expect(publish).toHaveBeenCalledWith(ORG, { type: "conversation.updated", conversationId: CONV });
  });

  it("mark unread reads up to 1 ms before the customer's newest message, so exactly that message is unread", async () => {
    await portalInboxService.markUnread(ORG, CONV);
    const patch = repo.applyState.mock.calls[0][2];
    expect((patch.staffLastReadAt as Date).getTime()).toBe(new Date("2026-12-03T09:00:00Z").getTime() - 1);
  });

  it("mark unread does nothing when the customer never wrote", async () => {
    repo.findOne.mockResolvedValue(row({ lastCustomerAt: null, unreadCount: 0 }));
    await portalInboxService.markUnread(ORG, CONV);
    expect(repo.applyState).not.toHaveBeenCalled();
  });
});

describe("unread and needs-reply flags", () => {
  it("answered by staff: not waiting; unread follows the stored unread count", async () => {
    repo.findOne.mockResolvedValue(row({ lastAgentAt: new Date("2026-12-03T10:00:00Z"), unreadCount: 0 }));
    expect(await portalInboxService.getConversation(ORG, CONV)).toMatchObject({ needs_reply: false, unread: false, unread_count: 0 });
  });
  it("the customer wrote after the last staff message: waiting", async () => {
    repo.findOne.mockResolvedValue(row({ lastAgentAt: new Date("2026-12-02T10:00:00Z") }));
    expect(await portalInboxService.getConversation(ORG, CONV)).toMatchObject({ needs_reply: true });
  });
  it("read but not answered: waiting yet not unread", async () => {
    repo.findOne.mockResolvedValue(row({ unreadCount: 0, staffLastReadAt: new Date("2026-12-03T09:30:00Z") }));
    expect(await portalInboxService.getConversation(ORG, CONV)).toMatchObject({ needs_reply: true, unread: false });
  });
});

describe("assign / unassign", () => {
  beforeEach(() => {
    vi.mocked(userOrgRolesRepository.findHomeworkerUserIds).mockResolvedValue([]);
    vi.mocked(userOrgRolesRepository.findReferralAgentUserIds).mockResolvedValue([]);
  });

  it("assigns an active member of the same org", async () => {
    repo.findActiveOrgMember.mockResolvedValue({ id: "u2", name: "Bea" });
    await portalInboxService.assign(ORG, CONV, "u2");
    expect(repo.findActiveOrgMember).toHaveBeenCalledWith(ORG, "u2");
    expect(repo.applyState).toHaveBeenCalledWith(ORG, CLIENT, { statusIfNew: "open", assignedUserId: "u2" });
    expect(publish).toHaveBeenCalledWith(ORG, { type: "conversation.updated", conversationId: CONV });
  });

  it("a user who is not an active member of this org (another agency, suspended, banned, unknown) is a 404 and nothing is written", async () => {
    repo.findActiveOrgMember.mockResolvedValue(null);
    await expect(portalInboxService.assign(ORG, CONV, "u9")).rejects.toMatchObject({ statusCode: 404 });
    expect(repo.applyState).not.toHaveBeenCalled();
  });

  it("a homeworker or a referral agent cannot be assigned (they cannot open the Inbox): 400 with a plain message", async () => {
    repo.findActiveOrgMember.mockResolvedValue({ id: "hw", name: "Hanna" });
    vi.mocked(userOrgRolesRepository.findHomeworkerUserIds).mockResolvedValue(["hw"]);
    await expect(portalInboxService.assign(ORG, CONV, "hw")).rejects.toMatchObject({ statusCode: 400, message: expect.stringContaining("cannot open the Inbox") });
    repo.findActiveOrgMember.mockResolvedValue({ id: "ref", name: "Rae" });
    vi.mocked(userOrgRolesRepository.findReferralAgentUserIds).mockResolvedValue(["ref"]);
    await expect(portalInboxService.assign(ORG, CONV, "ref")).rejects.toMatchObject({ statusCode: 400 });
    expect(userOrgRolesRepository.findReferralAgentUserIds).toHaveBeenCalledWith({ orgId: ORG });
    expect(repo.applyState).not.toHaveBeenCalled();
  });

  it("unassign clears the assignee", async () => {
    await portalInboxService.unassign(ORG, CONV);
    expect(repo.applyState).toHaveBeenCalledWith(ORG, CLIENT, { statusIfNew: "open", assignedUserId: null });
  });
});

describe("snooze / done / reopen / type", () => {
  it("snooze sets status open with the end time", async () => {
    const until = new Date(Date.now() + 2 * DAY);
    await portalInboxService.snooze(ORG, CONV, until);
    expect(repo.applyState).toHaveBeenCalledWith(ORG, CLIENT, { statusIfNew: "open", status: "open", snoozedUntil: until });
  });

  it("a snooze in the past is a 400", async () => {
    await expect(portalInboxService.snooze(ORG, CONV, new Date(Date.now() - 1000))).rejects.toMatchObject({ statusCode: 400 });
    expect(repo.applyState).not.toHaveBeenCalled();
  });

  it("like the Inbox, a snooze 300+ days away means Done", async () => {
    await portalInboxService.snooze(ORG, CONV, new Date(Date.now() + 365 * DAY));
    expect(repo.applyState).toHaveBeenCalledWith(ORG, CLIENT, { statusIfNew: "open", status: "done", snoozedUntil: null });
  });

  it("unsnooze clears the snooze only", async () => {
    await portalInboxService.unsnooze(ORG, CONV);
    expect(repo.applyState).toHaveBeenCalledWith(ORG, CLIENT, { statusIfNew: "open", snoozedUntil: null });
  });

  it("done marks it done and clears any snooze; it shows as status closed", async () => {
    repo.findOne.mockResolvedValueOnce(row()).mockResolvedValueOnce(row({ status: "done" }));
    const dto = await portalInboxService.done(ORG, CONV);
    expect(repo.applyState).toHaveBeenCalledWith(ORG, CLIENT, { statusIfNew: "open", status: "done", snoozedUntil: null });
    expect(dto.status).toBe("closed");
    expect(dto.snoozed_until).toBeNull();
  });

  it("reopen puts it back to open with no snooze", async () => {
    await portalInboxService.reopen(ORG, CONV);
    expect(repo.applyState).toHaveBeenCalledWith(ORG, CLIENT, { statusIfNew: "open", status: "open", snoozedUntil: null });
  });

  it("an expired snooze reads as open (snoozed_until is null), a future one is reported", async () => {
    repo.findOne.mockResolvedValueOnce(row({ status: "open", snoozedUntil: new Date(Date.now() - 1000) }));
    expect((await portalInboxService.getConversation(ORG, CONV)).snoozed_until).toBeNull();
    const future = new Date(Date.now() + DAY);
    repo.findOne.mockResolvedValueOnce(row({ status: "open", snoozedUntil: future }));
    expect((await portalInboxService.getConversation(ORG, CONV)).snoozed_until).toBe(future.toISOString());
  });

  it("sets and clears the Sales/Admin type", async () => {
    await portalInboxService.setType(ORG, CONV, "admin");
    expect(repo.applyState).toHaveBeenLastCalledWith(ORG, CLIENT, { statusIfNew: "open", conversationType: "admin" });
    await portalInboxService.setType(ORG, CONV, null);
    expect(repo.applyState).toHaveBeenLastCalledWith(ORG, CLIENT, { statusIfNew: "open", conversationType: null });
  });
});

describe("recordCustomerMessage (inbound)", () => {
  it("reopens a Done or snoozed conversation, stamps the customer's time and publishes message.received for the client's own org", async () => {
    repo.findClientOrgId.mockResolvedValue(ORG);
    await portalInboxService.recordCustomerMessage(CLIENT);
    expect(repo.applyState).toHaveBeenCalledWith(ORG, CLIENT, { status: "open", snoozedUntil: null });
    expect(publish).toHaveBeenCalledWith(ORG, { type: "message.received", conversationId: CONV });
  });

  it("a client with no agency fails closed: throws (the caller logs it), writes and publishes nothing", async () => {
    repo.findClientOrgId.mockResolvedValue(null);
    await expect(portalInboxService.recordCustomerMessage(CLIENT)).rejects.toThrow(/no agency/);
    expect(repo.applyState).not.toHaveBeenCalled();
    expect(publish).not.toHaveBeenCalled();
  });
});

describe("recordLiveChatReply", () => {
  it("marks the portal conversation answered and read and publishes message.sent", async () => {
    repo.findPortalClientForLiveChat.mockResolvedValue({ clientId: CLIENT, orgId: ORG });
    repo.findOne.mockResolvedValue(row({ status: "done", lastAgentAt: new Date("2026-12-04T10:00:00Z") }));
    await portalInboxService.recordLiveChatReply("chat-1");
    // "Answered" is derived from the messages the bridge wrote; a row created here keeps the status it now reads as.
    expect(repo.applyState).toHaveBeenCalledWith(ORG, CLIENT, { staffLastReadAt: "now", statusIfNew: "done" });
    expect(publish).toHaveBeenCalledWith(ORG, { type: "message.sent", conversationId: CONV });
  });

  it("ignores a chat that is not a portal chat", async () => {
    repo.findPortalClientForLiveChat.mockResolvedValue(null);
    await portalInboxService.recordLiveChatReply("chat-2");
    expect(repo.applyState).not.toHaveBeenCalled();
    expect(publish).not.toHaveBeenCalled();
  });
});

describe("badgeCounts", () => {
  it("maps the repository counts and is scoped to the caller's org and user", async () => {
    repo.badgeCounts.mockResolvedValue({ open: 7, snoozed: 2, unassigned: 3, unanswered: 4, unansweredMine: 1, unread: 5, unreadMine: 2 });
    expect(await portalInboxService.badgeCounts(ORG, ME)).toEqual({
      open_count: 7,
      snoozed_count: 2,
      unassigned_count: 3,
      total_unanswered: 4,
      unanswered_assigned_to_me: 1,
      unread_count: 5,
      unread_assigned_to_me: 2,
      is_multi_agent: false,
    });
    expect(repo.badgeCounts).toHaveBeenCalledWith(ORG, ME, expect.any(Date));
  });
});

describe("notificationLinks", () => {
  it("Inbox users get the Inbox conversation link; homeworkers and referral agents (who cannot open the Inbox) keep the Live Chat link", async () => {
    vi.mocked(userOrgRolesRepository.findHomeworkerUserIds).mockResolvedValue(["hw-1"]);
    vi.mocked(userOrgRolesRepository.findReferralAgentUserIds).mockResolvedValue(["ref-1"]);
    const links = await portalInboxService.notificationLinks(ORG, CLIENT, "chat-1", ["agent-1", "hw-1", "ref-1"]);
    expect(userOrgRolesRepository.findHomeworkerUserIds).toHaveBeenCalledWith({ orgId: ORG });
    expect(userOrgRolesRepository.findReferralAgentUserIds).toHaveBeenCalledWith({ orgId: ORG });
    expect(links.get("agent-1")).toBe(`/conversations?conversation=portal%3A${CLIENT}`);
    expect(links.get("hw-1")).toBe("/chat?conversation=chat-1");
    expect(links.get("ref-1")).toBe("/chat?conversation=chat-1");
  });

  it("if the roles cannot be read, everyone gets the Live Chat link (which every recipient can open) and an error is logged", async () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => undefined);
    vi.mocked(userOrgRolesRepository.findHomeworkerUserIds).mockRejectedValue(new Error("db down"));
    vi.mocked(userOrgRolesRepository.findReferralAgentUserIds).mockResolvedValue([]);
    const links = await portalInboxService.notificationLinks(ORG, CLIENT, "chat-1", ["agent-1", "hw-1"]);
    expect([...links.values()]).toEqual(["/chat?conversation=chat-1", "/chat?conversation=chat-1"]);
    expect(errorSpy).toHaveBeenCalledTimes(1);
    errorSpy.mockRestore();
  });

  it("a client with no org fails closed to Live Chat links without reading roles", async () => {
    const links = await portalInboxService.notificationLinks(null, CLIENT, "chat-1", ["agent-1"]);
    expect(links.get("agent-1")).toBe("/chat?conversation=chat-1");
    expect(userOrgRolesRepository.findHomeworkerUserIds).not.toHaveBeenCalled();
  });
});

describe("AppError usage", () => {
  it("throws the shared AppError class", async () => {
    repo.findOne.mockResolvedValue(null);
    await expect(portalInboxService.getConversation(ORG, CONV)).rejects.toBeInstanceOf(AppError);
  });
});
