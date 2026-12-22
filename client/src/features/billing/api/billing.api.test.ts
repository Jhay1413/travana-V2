import { describe, it, expect, vi, beforeEach } from "vitest";

// The shared client's interceptor has already unwrapped { data: X }, so the mock answers with the payload itself.
vi.mock("@/api/client/axios-client", () => ({ default: { get: vi.fn(), post: vi.fn(), patch: vi.fn(), delete: vi.fn() } }));

import axiosClient from "@/api/client/axios-client";
import { billingApi } from "./billing.api";

const http = vi.mocked(axiosClient);

beforeEach(() => vi.resetAllMocks());

describe("billingApi returns the already-unwrapped payload", () => {
  it("reads", async () => {
    http.get.mockResolvedValue({ data: { status: "active" } });
    expect(await billingApi.overview()).toEqual({ status: "active" });
    http.get.mockResolvedValue({ data: { rows: [] } });
    expect(await billingApi.usage()).toEqual({ rows: [] });
    http.get.mockResolvedValue({ data: [{ code: "starter" }] });
    expect(await billingApi.plans()).toEqual([{ code: "starter" }]);
    http.get.mockResolvedValue({ data: [{ id: "pm_1" }] });
    expect(await billingApi.paymentMethods()).toEqual([{ id: "pm_1" }]);
  });

  it("a null payload (nothing to preview) stays null", async () => {
    http.get.mockResolvedValue({ data: null });
    expect(await billingApi.upcomingInvoice()).toBeNull();
  });

  it("changes", async () => {
    http.post.mockResolvedValue({ data: { url: "https://stripe.test/x" } });
    expect(await billingApi.checkout({ planCode: "growth", interval: "month" })).toEqual({ url: "https://stripe.test/x" });
    http.post.mockResolvedValue({ data: { description: "10% off" } });
    expect(await billingApi.applyPromo("SAVE")).toEqual({ description: "10% off" });
    http.patch.mockResolvedValue({ data: { companyName: "Tina Ltd" } });
    expect(await billingApi.saveDetails({ companyName: "Tina Ltd" } as never)).toEqual({ companyName: "Tina Ltd" });
    http.post.mockResolvedValue({ data: { sentTo: ["a@x.test"] } });
    expect(await billingApi.emailInvoice("inv-1")).toEqual({ sentTo: ["a@x.test"] });
  });
});
