import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ service: { list: vi.fn(), create: vi.fn(), revoke: vi.fn() } }));
vi.mock("./integration-token.service", () => ({ integrationTokenService: mocks.service }));

import { integrationTokenController } from "./integration-token.controller";

function mockRes() {
  const res: Record<string, ReturnType<typeof vi.fn>> = {};
  res.status = vi.fn().mockReturnValue(res);
  res.json = vi.fn().mockReturnValue(res);
  res.setHeader = vi.fn().mockReturnValue(res);
  return res;
}
const req = (over: Record<string, unknown> = {}) => ({ params: {}, body: {}, orgId: "org-1", orgRole: "org_admin", orgRoles: ["org_admin"], branchId: null, ...over }) as never;
const next = vi.fn();

beforeEach(() => vi.clearAllMocks());

describe("integration token controller", () => {
  it("create answers 201 with the full token, uncacheable", async () => {
    mocks.service.create.mockResolvedValue({ id: "t1", token: "trv_ab12cd34_x", name: "Grok" });
    const res = mockRes();
    await integrationTokenController.create(req({ body: { name: "Grok" } }), res as never, next);
    expect(mocks.service.create).toHaveBeenCalledWith(expect.objectContaining({ orgId: "org-1" }), "Grok");
    expect(res.setHeader).toHaveBeenCalledWith("Cache-Control", "no-store");
    expect(res.status).toHaveBeenCalledWith(201);
    expect(res.json).toHaveBeenCalledWith(expect.objectContaining({ success: true, data: expect.objectContaining({ token: "trv_ab12cd34_x" }) }));
  });

  it("list answers 200 and never caches", async () => {
    mocks.service.list.mockResolvedValue([]);
    const res = mockRes();
    await integrationTokenController.list(req(), res as never, next);
    expect(res.setHeader).toHaveBeenCalledWith("Cache-Control", "no-store");
    expect(res.status).toHaveBeenCalledWith(200);
  });

  it("revoke passes the id and the caller's scope", async () => {
    mocks.service.revoke.mockResolvedValue({ id: "t1" });
    const res = mockRes();
    await integrationTokenController.revoke(req({ params: { id: "t1" } }), res as never, next);
    expect(mocks.service.revoke).toHaveBeenCalledWith(expect.objectContaining({ orgId: "org-1" }), "t1");
    expect(res.status).toHaveBeenCalledWith(200);
  });

  it("a service error goes to the error middleware", async () => {
    const err = new Error("nope");
    mocks.service.revoke.mockRejectedValue(err);
    await integrationTokenController.revoke(req({ params: { id: "t1" } }), mockRes() as never, next);
    await new Promise((r) => setTimeout(r, 0));
    expect(next).toHaveBeenCalledWith(err);
  });
});
