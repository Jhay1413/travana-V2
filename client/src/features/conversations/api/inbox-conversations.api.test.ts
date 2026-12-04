import { beforeEach, describe, expect, it, vi } from "vitest";

// The routing seam: a portal id must reach ONLY the portal endpoints, everything else ONLY SendSeven's.
const ss = vi.hoisted(() => ({
  getById: vi.fn(),
  update: vi.fn(),
  assign: vi.fn(),
  snooze: vi.fn(),
  unsnooze: vi.fn(),
  close: vi.fn(),
  reopen: vi.fn(),
  typing: vi.fn(),
}));
const ssMessages = vi.hoisted(() => ({ send: vi.fn() }));
const portal = vi.hoisted(() => ({
  getById: vi.fn(),
  assign: vi.fn(),
  unassign: vi.fn(),
  snooze: vi.fn(),
  unsnooze: vi.fn(),
  close: vi.fn(),
  reopen: vi.fn(),
  markRead: vi.fn(),
  markUnread: vi.fn(),
  setType: vi.fn(),
  send: vi.fn(),
}));

vi.mock("./conversations.api", () => ({ conversationsApi: ss }));
vi.mock("./messages.api", () => ({ messagesApi: ssMessages }));
vi.mock("./portal-conversations.api", () => ({ portalConversationsApi: portal }));

import { inboxConversationsApi as api } from "./inbox-conversations.api";

const CLIENT = "0b7c9e66-7425-40de-944b-e07fc1f90ae7";
const PID = `portal:${CLIENT}`;
const SID = "7c9e6679-7425-40de-944b-e07fc1f90ae7";

function none(...groups: Record<string, ReturnType<typeof vi.fn>>[]) {
  for (const g of groups) for (const fn of Object.values(g)) expect(fn).not.toHaveBeenCalled();
}

beforeEach(() => {
  for (const g of [ss, ssMessages, portal]) for (const fn of Object.values(g)) fn.mockReset().mockResolvedValue({ id: "x" });
});

describe("portal ids go to the portal endpoints and never to SendSeven", () => {
  it("get, assign, unassign, snooze, unsnooze, close, reopen", async () => {
    await api.getById(PID);
    await api.assign(PID, "u1");
    await api.update(PID, { assigned_user_id: null });
    await api.snooze(PID, { snoozed_until: "2026-12-05T09:00:00Z", reopen_on_message: true });
    await api.unsnooze(PID);
    await api.close(PID);
    await api.reopen(PID);
    expect(portal.getById).toHaveBeenCalledWith(PID);
    expect(portal.assign).toHaveBeenCalledWith(PID, "u1");
    expect(portal.unassign).toHaveBeenCalledWith(PID);
    expect(portal.snooze).toHaveBeenCalledWith(PID, "2026-12-05T09:00:00Z");
    expect(portal.unsnooze).toHaveBeenCalledWith(PID);
    expect(portal.close).toHaveBeenCalledWith(PID);
    expect(portal.reopen).toHaveBeenCalledWith(PID);
    none(ss, ssMessages);
  });

  it("type, mark read, mark unread", async () => {
    await api.update(PID, { conversation_type: "sales" });
    await api.update(PID, { conversation_type: null });
    await api.markRead(PID);
    await api.markUnread(PID);
    expect(portal.setType).toHaveBeenNthCalledWith(1, PID, "sales");
    expect(portal.setType).toHaveBeenNthCalledWith(2, PID, null);
    expect(portal.markRead).toHaveBeenCalledWith(PID);
    expect(portal.markUnread).toHaveBeenCalledWith(PID);
    none(ss, ssMessages);
  });

  it("a generic PATCH that is only 'mark read' maps to the portal read endpoint", async () => {
    await api.update(PID, { needs_reply: false });
    expect(portal.markRead).toHaveBeenCalledWith(PID);
    none(ss);
  });

  it("refuses a PATCH it cannot translate instead of dropping it", async () => {
    await expect(api.update(PID, { notes: "x" })).rejects.toThrow(/not available/i);
    none(ss, portal);
  });

  it("sends a text reply to the portal endpoint, with no SendSeven call", async () => {
    await api.sendMessage({ conversation_id: PID, message_type: "text", text: "Hello" });
    expect(portal.send).toHaveBeenCalledWith(PID, "Hello");
    none(ss, ssMessages);
  });

  it("refuses attachments on a portal reply", async () => {
    await expect(api.sendMessage({ conversation_id: PID, text: "x", attachments: ["a1"] })).rejects.toThrow(/attachments/i);
    none(ss, ssMessages, portal);
  });

  it("never pings typing for a portal chat", async () => {
    await api.typing(PID, false);
    await api.typing(PID, true);
    none(ss, portal);
  });
});

describe("read and unread on a portal chat are sequenced", () => {
  it("sends 'unread' only after the earlier 'read' has finished, so the server ends unread", async () => {
    const log: string[] = [];
    portal.markRead.mockImplementation(async () => {
      log.push("read:start");
      await new Promise((r) => setTimeout(r, 30));
      log.push("read:end");
      return { id: "x" };
    });
    portal.markUnread.mockImplementation(async () => {
      log.push("unread:start");
      return { id: "x" };
    });
    const read = api.markRead(PID);
    const unread = api.markUnread(PID);
    await Promise.all([read, unread]);
    expect(log).toEqual(["read:start", "read:end", "unread:start"]);
  });

  it("still sends 'unread' when the earlier 'read' failed", async () => {
    portal.markRead.mockRejectedValue(new Error("down"));
    const read = api.markRead(PID).catch(() => undefined);
    await api.markUnread(PID);
    await read;
    expect(portal.markUnread).toHaveBeenCalledWith(PID);
  });
});

describe("SendSeven ids keep going to SendSeven", () => {
  it("routes every action to the SendSeven API and none to the portal", async () => {
    await api.getById(SID);
    await api.assign(SID, "u1");
    await api.update(SID, { assigned_user_id: null });
    await api.snooze(SID, { snoozed_until: "2026-12-05T09:00:00Z", reopen_on_message: true });
    await api.unsnooze(SID);
    await api.close(SID, {});
    await api.reopen(SID);
    await api.markRead(SID);
    await api.markUnread(SID);
    await api.sendMessage({ conversation_id: SID, text: "hi" });
    await api.typing(SID, false);
    expect(ss.getById).toHaveBeenCalledWith(SID);
    expect(ss.assign).toHaveBeenCalledWith(SID, "u1");
    expect(ss.update).toHaveBeenCalledWith(SID, { assigned_user_id: null });
    expect(ss.update).toHaveBeenCalledWith(SID, { needs_reply: false });
    expect(ss.snooze).toHaveBeenCalledWith(SID, { snoozed_until: "2026-12-05T09:00:00Z", reopen_on_message: true });
    expect(ss.unsnooze).toHaveBeenCalledWith(SID);
    expect(ss.close).toHaveBeenCalledWith(SID, {});
    expect(ss.reopen).toHaveBeenCalledWith(SID);
    expect(ssMessages.send).toHaveBeenCalledWith({ conversation_id: SID, text: "hi" });
    expect(ss.typing).toHaveBeenCalledWith(SID, false);
    none(portal);
  });

  it("'mark as unread' stays local-only for SendSeven (no request)", async () => {
    await api.markUnread(SID);
    none(ss, ssMessages, portal);
  });
});
