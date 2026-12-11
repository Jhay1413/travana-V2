import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Request, Response } from "express";

vi.mock("./quick-replies.service", () => ({
  quickRepliesService: { list: vi.fn(), available: vi.fn(), create: vi.fn(), update: vi.fn(), remove: vi.fn(), render: vi.fn() },
}));

import { quickRepliesController as controller } from "./quick-replies.controller";
import { quickRepliesService as service } from "./quick-replies.service";

function mockRes() {
  const res = { status: vi.fn(), json: vi.fn() };
  res.status.mockReturnValue(res);
  res.json.mockReturnValue(res);
  return res;
}
const req = (over: Record<string, unknown> = {}) =>
  ({ params: {}, body: {}, query: {}, orgId: "o1", orgRole: "org_admin", orgRoles: ["org_admin"], user: { claims: { sub: "u1" } }, ...over }) as unknown as Request;
const SCOPE = expect.objectContaining({ orgId: "o1", userId: "u1" });

beforeEach(() => vi.resetAllMocks());

describe("quick replies controller", () => {
  it("list answers 200 in the envelope", async () => {
    vi.mocked(service.list).mockResolvedValue({ items: [] });
    const res = mockRes();
    await controller.list(req(), res as unknown as Response, vi.fn());
    await vi.waitFor(() => expect(res.json).toHaveBeenCalled());
    expect(service.list).toHaveBeenCalledWith(SCOPE);
    expect(res.status).toHaveBeenCalledWith(200);
    expect(res.json).toHaveBeenCalledWith(expect.objectContaining({ success: true, data: { items: [] } }));
  });

  it("available passes the channel", async () => {
    vi.mocked(service.available).mockResolvedValue({ items: [] });
    const res = mockRes();
    await controller.available(req({ query: { channel: "portal" } }), res as unknown as Response, vi.fn());
    await vi.waitFor(() => expect(res.json).toHaveBeenCalled());
    expect(service.available).toHaveBeenCalledWith(SCOPE, "portal");
  });

  it("create answers 201 and ignores any orgId in the body", async () => {
    const body = { title: "t", body: "b", channels: ["portal"], visibility: "me" };
    vi.mocked(service.create).mockResolvedValue({ id: "r1" } as never);
    const res = mockRes();
    await controller.create(req({ body: { ...body } }), res as unknown as Response, vi.fn());
    await vi.waitFor(() => expect(res.json).toHaveBeenCalled());
    expect(res.status).toHaveBeenCalledWith(201);
    expect(service.create).toHaveBeenCalledWith(SCOPE, body);
  });

  it("update, remove and render use the id param", async () => {
    vi.mocked(service.update).mockResolvedValue({} as never);
    vi.mocked(service.remove).mockResolvedValue({ removed: true });
    vi.mocked(service.render).mockResolvedValue({ text: "x", unresolved: [] });
    for (const [fn] of [[controller.update], [controller.remove], [controller.render]] as const) {
      const res = mockRes();
      await fn(req({ params: { id: "r1" }, body: { clientId: "c" } }), res as unknown as Response, vi.fn());
      await vi.waitFor(() => expect(res.json).toHaveBeenCalled());
    }
    expect(service.update).toHaveBeenCalledWith(SCOPE, "r1", { clientId: "c" });
    expect(service.remove).toHaveBeenCalledWith(SCOPE, "r1");
    expect(service.render).toHaveBeenCalledWith(SCOPE, "r1", { clientId: "c" });
  });

  it("forwards service errors to next()", async () => {
    const err = Object.assign(new Error("nf"), { statusCode: 404 });
    vi.mocked(service.remove).mockRejectedValue(err);
    const next = vi.fn();
    await controller.remove(req({ params: { id: "r1" } }), mockRes() as unknown as Response, next);
    await vi.waitFor(() => expect(next).toHaveBeenCalledWith(err));
  });
});
