import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Request, Response } from "express";

vi.mock("./catalogue-history.service", () => ({
  catalogueHistoryService: { snapshot: vi.fn(), recordChange: vi.fn() },
}));

import { catalogueHistoryService as service } from "./catalogue-history.service";
import { catalogueRecorder, createCatalogueRecorder } from "./catalogue-history.middleware";

function setup(method: string, path: string, status = 200) {
  const originalSend = vi.fn();
  const res = { statusCode: status, send: originalSend } as unknown as Response;
  const req = { method, path, orgId: "org1", user: { authType: "password", userId: "u1" } } as unknown as Request;
  const next = vi.fn();
  return { req, res, next, originalSend };
}
const tick = () => new Promise((r) => setTimeout(r, 0));

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(service.snapshot).mockResolvedValue({ id: "r1", name: "Old" });
  vi.mocked(service.recordChange).mockResolvedValue(undefined);
});

describe("catalogueRecorder", () => {
  it("passes reads and non-catalogue paths straight through", () => {
    const a = setup("GET", "/resorts");
    catalogueRecorder(a.req, a.res, a.next);
    const b = setup("POST", "/tour-operators");
    catalogueRecorder(b.req, b.res, b.next);
    expect(a.next).toHaveBeenCalledOnce();
    expect(b.next).toHaveBeenCalledOnce();
    expect(service.snapshot).not.toHaveBeenCalled();
  });

  it("snapshots before an edit and records after the response, holding the response until then", async () => {
    const { req, res, next, originalSend } = setup("PATCH", "/resorts/r1");
    const send = res.send;
    catalogueRecorder(req, res, next);
    await tick();
    expect(service.snapshot).toHaveBeenCalledWith("resorts", "r1");
    expect(next).toHaveBeenCalledOnce();
    res.send('{"data":{"id":"r1"}}');
    await tick();
    expect(service.recordChange).toHaveBeenCalledWith({
      slug: "resorts", action: "update", entityId: "r1", before: { id: "r1", name: "Old" }, actor: { userId: "u1", orgId: "org1" },
    });
    expect(originalSend).toHaveBeenCalledWith('{"data":{"id":"r1"}}');
    expect(send).not.toBe(res.send);
  });

  it("takes the new id of a create from the response body", async () => {
    const { req, res, next } = setup("POST", "/accommodations", 201);
    catalogueRecorder(req, res, next);
    await tick();
    res.send(JSON.stringify({ success: true, data: { id: "new1" } }));
    await tick();
    expect(service.snapshot).not.toHaveBeenCalled();
    expect(service.recordChange).toHaveBeenCalledWith(expect.objectContaining({ slug: "accommodation-list", action: "create", entityId: "new1", before: null }));
  });

  it("records nothing for a failed write but still answers", async () => {
    const { req, res, next, originalSend } = setup("PATCH", "/resorts/r1", 400);
    catalogueRecorder(req, res, next);
    await tick();
    res.send("bad");
    expect(service.recordChange).not.toHaveBeenCalled();
    expect(originalSend).toHaveBeenCalledWith("bad");
  });

  it("never fails the user's request when the history write fails", async () => {
    vi.mocked(service.recordChange).mockRejectedValue(new Error("db down"));
    const spy = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const { req, res, next, originalSend } = setup("DELETE", "/lodges/l1", 204);
    catalogueRecorder(req, res, next);
    await tick();
    res.send();
    await tick();
    expect(originalSend).toHaveBeenCalledOnce();
    spy.mockRestore();
  });

  it("maps a router mounted elsewhere through its prefix", async () => {
    const { req, res, next } = setup("POST", "/", 201);
    createCatalogueRecorder("/airports")(req, res, next);
    await tick();
    res.send(JSON.stringify({ data: { id: "a1" } }));
    await tick();
    expect(service.recordChange).toHaveBeenCalledWith(expect.objectContaining({ slug: "airports", action: "create", entityId: "a1" }));
  });
});
