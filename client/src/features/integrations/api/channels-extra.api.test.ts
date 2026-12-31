import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("@/api/client/axios-client", () => ({ default: { get: vi.fn(), post: vi.fn() } }));

import axiosClient from "@/api/client/axios-client";
import { channelsExtraApi } from "./channels-extra.api";

beforeEach(() => vi.clearAllMocks());

describe("channelsExtraApi.setUpWorkspace", () => {
  it("posts to the workspace endpoint with no body (the server takes the agency from the session)", async () => {
    vi.mocked(axiosClient.post).mockResolvedValue({ data: { provisioned: true } });
    await expect(channelsExtraApi.setUpWorkspace()).resolves.toEqual({ provisioned: true });
    expect(axiosClient.post).toHaveBeenCalledWith("/api/v2/channels/workspace");
  });

  it("passes the server's error on", async () => {
    vi.mocked(axiosClient.post).mockRejectedValue(new Error("Messaging isn't switched on"));
    await expect(channelsExtraApi.setUpWorkspace()).rejects.toThrow("Messaging isn't switched on");
  });
});
