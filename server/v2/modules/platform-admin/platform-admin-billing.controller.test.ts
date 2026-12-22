import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("./platform-admin-billing.service", () => ({
  platformAdminBillingService: { get: vi.fn(), setMode: vi.fn(), resync: vi.fn(), grantCredit: vi.fn() },
}));

import { platformAdminBillingController } from "./platform-admin-billing.controller";
import { platformAdminBillingService } from "./platform-admin-billing.service";

function mockRes() {
  const res = { status: vi.fn(), json: vi.fn() };
  res.status.mockReturnValue(res);
  return res;
}
const ORG = "3f2b8c1e-6a4d-4b1e-9c7a-2d5e8f0a1b3c";
const req = (body: unknown = {}) =>
  ({ params: { id: ORG }, body, ip: "9.9.9.9", socket: {}, headers: { "user-agent": "ua" }, session: {}, user: { authType: "password", userId: "pa1" } }) as never;

beforeEach(() => vi.resetAllMocks());

describe("platformAdminBillingController", () => {
  it("get reads the :id agency and uses the success envelope", async () => {
    vi.mocked(platformAdminBillingService.get).mockResolvedValue({ status: "active" } as never);
    const res = mockRes();
    await platformAdminBillingController.get(req(), res as never, vi.fn());
    expect(platformAdminBillingService.get).toHaveBeenCalledWith(ORG);
    expect(res.status).toHaveBeenCalledWith(200);
    expect(res.json).toHaveBeenCalledWith({ success: true, message: "Success", data: { status: "active" } });
  });

  it("setMode passes the validated mode and the acting admin", async () => {
    vi.mocked(platformAdminBillingService.setMode).mockResolvedValue({ billingMode: "stripe", changed: true });
    const res = mockRes();
    await platformAdminBillingController.setMode(req({ mode: "stripe" }), res as never, vi.fn());
    expect(platformAdminBillingService.setMode).toHaveBeenCalledWith(ORG, "stripe", expect.objectContaining({ userId: "pa1", ipAddress: "9.9.9.9", userAgent: "ua" }));
    expect(res.json).toHaveBeenCalledWith({ success: true, message: "Billing mode updated", data: { billingMode: "stripe", changed: true } });
  });

  it("resync and credit pass the agency, the body and the actor", async () => {
    vi.mocked(platformAdminBillingService.resync).mockResolvedValue({ status: "active", planCode: "growth", locked: false, lockChanged: false });
    vi.mocked(platformAdminBillingService.grantCredit).mockResolvedValue({ creditedCents: 500, balanceCents: 500 });
    await platformAdminBillingController.resync(req(), mockRes() as never, vi.fn());
    expect(platformAdminBillingService.resync).toHaveBeenCalledWith(ORG, expect.objectContaining({ userId: "pa1" }));
    const body = { amountPounds: 5, reason: "Goodwill", requestId: "11111111-1111-4111-8111-111111111111" };
    const res = mockRes();
    await platformAdminBillingController.credit(req(body), res as never, vi.fn());
    expect(platformAdminBillingService.grantCredit).toHaveBeenCalledWith(ORG, body, expect.objectContaining({ userId: "pa1" }));
    expect(res.json).toHaveBeenCalledWith({ success: true, message: "Credit added", data: { creditedCents: 500, balanceCents: 500 } });
  });

  it("hands service errors (409, 503) on to the error middleware", async () => {
    const err = Object.assign(new Error("live subscription"), { statusCode: 409 });
    vi.mocked(platformAdminBillingService.setMode).mockRejectedValue(err);
    const next = vi.fn();
    await platformAdminBillingController.setMode(req({ mode: "manual" }), mockRes() as never, next);
    await new Promise((resolve) => setImmediate(resolve));
    expect(next).toHaveBeenCalledWith(err);
  });
});
