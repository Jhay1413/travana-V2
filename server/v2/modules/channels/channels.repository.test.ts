import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("../../utils/sendseven", () => ({
  isSendSevenConfigured: vi.fn(() => true),
  useSampleData: vi.fn(() => false),
  sendSevenRequest: vi.fn(),
}));

import { sendSevenRequest } from "../../utils/sendseven";
import { channelsRepository } from "./channels.repository";

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(sendSevenRequest).mockResolvedValue({});
});

describe("channelsRepository paths built from a channel id", () => {
  it("encodes the id in the DELETE path so a crafted id cannot reach another SendSeven path", async () => {
    await channelsRepository.deleteChannel("abc/../health?x=1#y");
    expect(sendSevenRequest).toHaveBeenCalledWith("DELETE", "/channels/abc%2F..%2Fhealth%3Fx%3D1%23y", {});
  });

  it("leaves an ordinary id unchanged", async () => {
    await channelsRepository.deleteChannel("7d1c2f10-aaaa-bbbb-cccc-1234567890ab");
    expect(sendSevenRequest).toHaveBeenCalledWith("DELETE", "/channels/7d1c2f10-aaaa-bbbb-cccc-1234567890ab", {});
  });

  it("encodes the id in the WhatsApp status path", async () => {
    await channelsRepository.whatsappStatus("a/b");
    expect(sendSevenRequest).toHaveBeenCalledWith("GET", "/whatsapp/channels/a%2Fb/account-status", {});
  });
});
