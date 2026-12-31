import { beforeEach, describe, expect, it, vi } from "vitest";

// The shared client's interceptor has already unwrapped { data: X }, so the mock answers with the payload itself.
vi.mock("@/api/client/axios-client", () => ({ default: { get: vi.fn(), post: vi.fn(), put: vi.fn(), delete: vi.fn() } }));

import axiosClient from "@/api/client/axios-client";
import { isellCheckApi } from "./isell-check.api";

const http = vi.mocked(axiosClient);

beforeEach(() => vi.resetAllMocks());

describe("isellCheckApi returns the already-unwrapped payload (never unwraps twice)", () => {
  it("tokens", async () => {
    http.get.mockResolvedValue({ data: [{ id: "t1", name: "Grok" }] });
    expect(await isellCheckApi.tokens()).toEqual([{ id: "t1", name: "Grok" }]);
    expect(http.get).toHaveBeenCalledWith("/api/v2/integration-tokens");
    http.post.mockResolvedValue({ data: { id: "t1", token: "trv_x_y" } });
    expect(await isellCheckApi.createToken("Grok")).toEqual({ id: "t1", token: "trv_x_y" });
    expect(http.post).toHaveBeenCalledWith("/api/v2/integration-tokens", { name: "Grok" });
    http.delete.mockResolvedValue({ data: { id: "t1", revokedAt: "2026-12-18T00:00:00Z" } });
    expect(await isellCheckApi.revokeToken("t1")).toEqual({ id: "t1", revokedAt: "2026-12-18T00:00:00Z" });
    expect(http.delete).toHaveBeenCalledWith("/api/v2/integration-tokens/t1");
  });

  it("a payload that itself has a `data` key is returned whole", async () => {
    // Only the interceptor unwraps; the api layer takes response.data as is.
    http.get.mockResolvedValue({ data: { data: "inner" } });
    expect(await isellCheckApi.routine()).toEqual({ data: "inner" });
  });

  it("routine, save, test", async () => {
    http.get.mockResolvedValue({ data: { enabled: true, hasSecret: true } });
    expect(await isellCheckApi.routine()).toEqual({ enabled: true, hasSecret: true });
    http.put.mockResolvedValue({ data: { enabled: false } });
    expect(await isellCheckApi.saveRoutine({ webhook_url: null, enabled: false })).toEqual({ enabled: false });
    expect(http.put).toHaveBeenCalledWith("/api/v2/grok-routine", { webhook_url: null, enabled: false });
    http.post.mockResolvedValue({ data: { ok: true, httpStatus: 200 } });
    expect(await isellCheckApi.testRoutine()).toEqual({ ok: true, httpStatus: 200 });
    expect(http.post).toHaveBeenCalledWith("/api/v2/grok-routine/test", {});
  });

  it("Check iSell now posts to the request endpoint and returns the payload as is", async () => {
    http.post.mockResolvedValue({ data: { requestedAt: "2026-12-18T10:00:00.000Z", dispatched: false, dispatchStatus: "not_configured" } });
    expect(await isellCheckApi.requestCheck("b1")).toEqual({ requestedAt: "2026-12-18T10:00:00.000Z", dispatched: false, dispatchStatus: "not_configured" });
    expect(http.post).toHaveBeenCalledWith("/api/v2/bookings/b1/isell-checks/request", {});
  });

  it("a booking's checks", async () => {
    http.get.mockResolvedValue({ data: { latest: null, history: [], comparison: null, requests: [] } });
    expect(await isellCheckApi.bookingChecks("b 1")).toEqual({ latest: null, history: [], comparison: null, requests: [] });
    expect(http.get).toHaveBeenCalledWith("/api/v2/bookings/b%201/isell-checks");
  });
});

describe("Update from iSell", () => {
  it("posts only the check id to the booking's override endpoint", async () => {
    http.post.mockResolvedValue({ data: { notice: null } });
    expect(await isellCheckApi.applyOverride("b1", "c1")).toEqual({ notice: null });
    expect(http.post).toHaveBeenCalledWith("/api/v2/bookings/b1/isell-checks/override", { checkId: "c1" });
  });
});
