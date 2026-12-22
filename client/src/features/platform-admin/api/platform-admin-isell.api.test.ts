import { beforeEach, describe, expect, it, vi } from "vitest";

// The shared client's interceptor has already unwrapped { data: X }, so the mock answers with the payload itself.
vi.mock("@/api/client/axios-client", () => ({ default: { get: vi.fn(), post: vi.fn(), put: vi.fn(), patch: vi.fn(), delete: vi.fn() } }));

import axiosClient from "@/api/client/axios-client";
import { platformAdminIsellApi } from "./platform-admin-isell.api";

const http = vi.mocked(axiosClient);
const ORG = "3f2b8a2e-7c1d-4f5e-9a3b-0d1e2f3a4b5c";
const BASE = `/api/v2/platform-admin/organizations/${ORG}/isell`;

beforeEach(() => vi.resetAllMocks());

describe("platformAdminIsellApi: one agency", () => {
  it("reads the panel and returns the payload as it is", async () => {
    http.get.mockResolvedValue({ data: { mode: "platform" } });
    expect(await platformAdminIsellApi.get(ORG)).toEqual({ mode: "platform" });
    expect(http.get).toHaveBeenCalledWith(BASE);
  });

  it("sends only the mode, the label and cap, the pause reason: never a password", async () => {
    http.put.mockResolvedValue({ data: {} });
    http.patch.mockResolvedValue({ data: {} });
    http.post.mockResolvedValue({ data: {} });
    await platformAdminIsellApi.setMode(ORG, "platform");
    expect(http.put).toHaveBeenCalledWith(`${BASE}/mode`, { mode: "platform" });
    await platformAdminIsellApi.update(ORG, { vaultLabel: "iSell - Acme", dailyCap: 100 });
    expect(http.patch).toHaveBeenCalledWith(BASE, { vaultLabel: "iSell - Acme", dailyCap: 100 });
    await platformAdminIsellApi.connect(ORG);
    expect(http.post).toHaveBeenLastCalledWith(`${BASE}/connect`, {});
    await platformAdminIsellApi.pause(ORG, "captcha");
    expect(http.post).toHaveBeenLastCalledWith(`${BASE}/pause`, { reason: "captcha" });
    await platformAdminIsellApi.resume(ORG);
    expect(http.post).toHaveBeenLastCalledWith(`${BASE}/resume`, {});
    expect(JSON.stringify([http.put.mock.calls, http.patch.mock.calls, http.post.mock.calls])).not.toMatch(/password|secret/i);
  });
});

describe("platformAdminIsellApi: the platform Grok Bot", () => {
  it("tokens: list, create (the full token comes back once), revoke", async () => {
    http.get.mockResolvedValue({ data: [{ id: "t1" }] });
    expect(await platformAdminIsellApi.tokens()).toEqual([{ id: "t1" }]);
    expect(http.get).toHaveBeenCalledWith("/api/v2/platform-admin/isell-platform/tokens");
    http.post.mockResolvedValue({ data: { id: "t1", token: "trv_x_y" } });
    expect(await platformAdminIsellApi.createToken("Grok")).toEqual({ id: "t1", token: "trv_x_y" });
    expect(http.post).toHaveBeenCalledWith("/api/v2/platform-admin/isell-platform/tokens", { name: "Grok" });
    http.delete.mockResolvedValue({ data: { id: "t1", revokedAt: "2026-12-18T00:00:00Z" } });
    await platformAdminIsellApi.revokeToken("t1");
    expect(http.delete).toHaveBeenCalledWith("/api/v2/platform-admin/isell-platform/tokens/t1");
  });

  it("routine: read, save and test", async () => {
    http.get.mockResolvedValue({ data: { hasUrl: true } });
    expect(await platformAdminIsellApi.routine()).toEqual({ hasUrl: true });
    http.put.mockResolvedValue({ data: { enabled: false } });
    await platformAdminIsellApi.saveRoutine({ webhook_url: null, enabled: false });
    expect(http.put).toHaveBeenCalledWith("/api/v2/platform-admin/isell-platform/routine", { webhook_url: null, enabled: false });
    http.post.mockResolvedValue({ data: { ok: true } });
    await platformAdminIsellApi.testRoutine();
    expect(http.post).toHaveBeenCalledWith("/api/v2/platform-admin/isell-platform/routine/test", {});
  });
});
