import { describe, it, expect, vi } from "vitest";
import type { Request, Response } from "express";

vi.mock("./deal-finder.controller", () => ({ dealFinderController: new Proxy({}, { get: () => vi.fn() }) }));

import router, { dealFinderImportLimiter, dealFinderMapLimiter, dealFinderPresignLimiter, dealFinderSaveLimiter } from "./deal-finder.routes";

function run(limiter: typeof dealFinderSaveLimiter, userId: string | null) {
  const res = { setHeader: vi.fn(), status: vi.fn(), json: vi.fn() };
  res.status.mockReturnValue(res);
  const req = { user: userId ? { authType: "password", userId } : undefined, ip: "9.9.9.9" } as unknown as Request;
  const next = vi.fn();
  limiter(req, res as unknown as Response, next);
  return { res, next };
}

describe("rate limits", () => {
  it("import-page: 60 an hour per user, the 61st answers 429, another user is unaffected", () => {
    for (let i = 0; i < 60; i++) expect(run(dealFinderImportLimiter, "imp-1").next).toHaveBeenCalledOnce();
    const blocked = run(dealFinderImportLimiter, "imp-1");
    expect(blocked.next).not.toHaveBeenCalled();
    expect(blocked.res.status).toHaveBeenCalledWith(429);
    expect(blocked.res.json).toHaveBeenCalledWith(expect.objectContaining({ success: false }));
    expect(run(dealFinderImportLimiter, "imp-2").next).toHaveBeenCalledOnce();
  });

  it("create + edit share one bucket of 60 an hour per user, separate from imports", () => {
    for (let i = 0; i < 60; i++) expect(run(dealFinderSaveLimiter, "save-1").next).toHaveBeenCalledOnce();
    expect(run(dealFinderSaveLimiter, "save-1").res.status).toHaveBeenCalledWith(429);
    expect(run(dealFinderImportLimiter, "save-1").next).toHaveBeenCalledOnce();
  });
});

describe("the mapper and presign limits", () => {
  it.each([
    ["map-to-ids", dealFinderMapLimiter],
    ["presign", dealFinderPresignLimiter],
  ])("%s: 60 an hour per user, then 429", (name, limiter) => {
    for (let i = 0; i < 60; i++) expect(run(limiter, `${name}-user`).next).toHaveBeenCalledOnce();
    expect(run(limiter, `${name}-user`).res.status).toHaveBeenCalledWith(429);
    expect(run(limiter, `${name}-other`).next).toHaveBeenCalledOnce();
  });
});

describe("route table", () => {
  type Layer = { route?: { path: string; methods: Record<string, boolean>; stack: { handle: unknown }[] } };
  const layers = (router as unknown as { stack: Layer[] }).stack.filter((l) => l.route).map((l) => l.route!);
  const paths = layers.map((r) => r.path);

  it("registers every contract endpoint", () => {
    const have = layers.flatMap((r) => Object.keys(r.methods).map((m) => `${m.toUpperCase()} ${r.path}`)).sort();
    expect(have).toEqual(
      [
        "GET /airports", "GET /tour-operators", "GET /supplier-scrapers", "POST /images/presign", "POST /import-page", "POST /map-to-ids",
        "GET /posts", "POST /posts", "GET /posts/:id", "PUT /posts/:id", "DELETE /posts/:id",
      ].sort(),
    );
  });

  it("puts the rate limiters on import-page, map-to-ids, presign, create and edit only", () => {
    const handlersOf = (method: string, path: string) =>
      layers.find((r) => r.path === path && r.methods[method])!.stack.map((s) => s.handle);
    expect(handlersOf("post", "/import-page")).toContain(dealFinderImportLimiter);
    expect(handlersOf("post", "/map-to-ids")).toContain(dealFinderMapLimiter);
    expect(handlersOf("post", "/images/presign")).toContain(dealFinderPresignLimiter);
    expect(handlersOf("post", "/posts")).toContain(dealFinderSaveLimiter);
    expect(handlersOf("put", "/posts/:id")).toContain(dealFinderSaveLimiter);
    expect(handlersOf("delete", "/posts/:id")).not.toContain(dealFinderSaveLimiter);
    expect(handlersOf("get", "/posts")).not.toContain(dealFinderSaveLimiter);
  });

  it("registers no bare /:id route that could capture a fixed path", () => {
    expect(paths.filter((p) => p.startsWith("/:"))).toEqual([]);
  });
});
