import { describe, it, expect, vi } from "vitest";
import type { NextFunction, Request, Response, Router } from "express";

vi.mock("./auto-messages.controller", () => ({
  autoMessagesController: { list: vi.fn(), update: vi.fn(), setSwitch: vi.fn(), setQuietHours: vi.fn(), upcoming: vi.fn(), test: vi.fn() },
}));

import router from "./auto-messages.routes";

type Handler = (req: Request, res: Response, next: NextFunction) => void;
interface Layer { route?: { path: string; methods: Record<string, boolean> }; handle: Handler }
const stack = (router as Router as unknown as { stack: Layer[] }).stack;

function guards(): Handler[] {
  const first = stack.findIndex((l) => l.route);
  expect(first).toBeGreaterThan(0);
  return stack.slice(0, first).map((l) => l.handle);
}

function statusFor(orgRoles: string[]): number | undefined {
  let status: number | undefined;
  const res = { status: (c: number) => { status = c; return res; }, json: () => res } as unknown as Response;
  const req = { orgRole: orgRoles[0], orgRoles } as unknown as Request;
  for (const g of guards()) {
    let passed = false;
    g(req, res, () => { passed = true; });
    if (!passed) return status;
  }
  return undefined;
}

describe("auto-messages routes", () => {
  it("allows managers and platform admins", () => {
    expect(statusFor(["org_admin"])).toBeUndefined();
    expect(statusFor(["branch_manager"])).toBeUndefined();
    expect(statusFor(["platform_admin"])).toBeUndefined();
  });

  it("denies agents, homeworkers and a homeworker who also manages", () => {
    expect(statusFor(["agent"])).toBe(403);
    expect(statusFor(["homeworker"])).toBe(403);
    expect(statusFor(["branch_manager", "homeworker"])).toBe(403);
  });

  it("registers /quiet-hours before /:key so it is never read as a key", () => {
    const paths = stack.filter((l) => l.route).map((l) => `${Object.keys(l.route!.methods)[0]} ${l.route!.path}`);
    expect(paths.indexOf("put /quiet-hours")).toBeLessThan(paths.indexOf("put /:key"));
    expect(paths).toEqual(expect.arrayContaining(["get /", "put /:key/switch", "get /:key/upcoming", "post /:key/test"]));
  });
});
