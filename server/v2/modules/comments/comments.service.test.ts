import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("./comments.repository", () => ({ commentsRepository: { privateReply: vi.fn() } }));
vi.mock("../usage/usage.service", () => ({ usageService: { recordSendsevenSend: vi.fn() } }));
vi.mock("../../realtime/realtime.service", () => ({ realtimeService: { publish: vi.fn() } }));

import { commentsService } from "./comments.service";
import { commentsRepository } from "./comments.repository";
import { usageService } from "../usage/usage.service";
import type { SsComment } from "./comments.types";

const comment = (over: Partial<SsComment> = {}): SsComment => ({ id: "sc1", external_id: "ext1", channel_id: "ch1", ...over });

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(commentsRepository.privateReply).mockResolvedValue({ comment_id: "sc1" });
});

describe("commentsService.privateReply usage", () => {
  // Any channel type other than "whatsapp" writes no WhatsApp usage event (see usage.service tests).
  it.each([
    ["instagram", "instagram"],
    ["facebook", "facebook"],
    [null, "facebook"],
  ])("a %s comment is recorded as %s, never WhatsApp", async (platform, channelType) => {
    await commentsService.privateReply("o1", comment({ platform }), { text: "hi" });
    expect(usageService.recordSendsevenSend).toHaveBeenCalledWith({ orgId: "o1", source: "manual" }, { channelType });
  });

  it("does not wait on usage recording", async () => {
    vi.mocked(usageService.recordSendsevenSend).mockReturnValue(new Promise<void>(() => undefined));
    await expect(commentsService.privateReply("o1", comment(), { text: "hi" })).resolves.toEqual({ comment_id: "sc1" });
  });
});
