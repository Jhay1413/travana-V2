import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { runWithSendSevenConfigAsync } from "../../utils/sendseven";

// An agency with no SendSeven link (a null tenant config) must see an honest empty inbox, never made-up data, and must
// never borrow the env token. The repositories are the layer under test; `fetch` is the layer below.

vi.mock("./conversations-assignment.repository", () => ({
  conversationsAssignmentRepository: {
    getMany: vi.fn(async () => new Map()),
    conversationIdsAssignedTo: vi.fn(async () => []),
  },
}));

import { conversationsRepository } from "./conversations.repository";
import { messagesRepository } from "../messages/messages.repository";
import { channelsRepository } from "../channels/channels.repository";
import { inboxesRepository } from "../inboxes/inboxes.repository";
import { commentsRepository } from "../comments/comments.repository";

const fetchMock = vi.fn();
const unlinked = <T>(fn: () => Promise<T>) => runWithSendSevenConfigAsync(null, fn);

beforeEach(() => {
  vi.stubGlobal("fetch", fetchMock);
  vi.stubEnv("CONVERSATIONS_API_URL", "https://sendseven.invalid/api/v1");
  vi.stubEnv("CONVERSATIONS_API_TOKEN", "shared-env-token");
  vi.spyOn(console, "warn").mockImplementation(() => {});
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  fetchMock.mockReset();
});

describe("inbox reads for an agency with no SendSeven link", () => {
  it("lists no conversations", async () => {
    const list = await unlinked(() => conversationsRepository.list({ page: 2, pageSize: 25 }));
    expect(list.items).toEqual([]);
    expect(list.pagination).toMatchObject({ total: 0, page: 2, page_size: 25, has_next: false });
  });

  it("counts nothing, so no menu badge", async () => {
    const counts = await unlinked(() => conversationsRepository.badgeCounts());
    expect(counts).toEqual({
      unanswered_assigned_to_me: 0,
      unassigned_count: 0,
      total_unanswered: 0,
      open_count: 0,
      snoozed_count: 0,
      is_multi_agent: false,
    });
  });

  it("has no channels, inboxes, comments or posts", async () => {
    await unlinked(async () => {
      expect(channelsRepository.isConfigured()).toBe(false);
      expect(await channelsRepository.listChannels()).toEqual([]);
      expect(await channelsRepository.channelHealth()).toMatchObject({ has_errors: false, integrations: [] });
      expect((await inboxesRepository.list()).items).toEqual([]);
      expect((await commentsRepository.list({})).items).toEqual([]);
      expect((await commentsRepository.listPosts({})).items).toEqual([]);
      expect((await commentsRepository.capabilities()).items).toEqual([]);
    });
  });

  it("never calls SendSeven for them", async () => {
    await unlinked(async () => {
      await conversationsRepository.list({});
      await conversationsRepository.badgeCounts();
    });
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe("actions for an agency with no SendSeven link", () => {
  it.each([
    ["send", () => messagesRepository.send({ text: "hi" })],
    ["internal note", () => messagesRepository.createInternalNote({ text: "hi" })],
    ["assign", () => conversationsRepository.assign("c1", "u1")],
    ["close", () => conversationsRepository.close("c1", {})],
    ["snooze", () => conversationsRepository.snooze("c1", { snoozed_until: "2030-01-01T00:00:00Z" })],
    ["update", () => conversationsRepository.update("c1", { needs_reply: false })],
    ["bulk close", () => conversationsRepository.bulkClose({ conversation_ids: ["c1"] })],
    ["open a conversation", () => conversationsRepository.getById("c1")],
  ])("fails closed on %s", async (_name, run) => {
    await expect(unlinked<unknown>(run)).rejects.toMatchObject({ statusCode: 503 });
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
