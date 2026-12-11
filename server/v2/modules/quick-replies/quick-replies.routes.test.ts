import { describe, expect, it, vi } from "vitest";
import type { NextFunction, Request, Response, Router } from "express";

vi.mock("./quick-replies.controller", () => ({
  quickRepliesController: { list: vi.fn(), available: vi.fn(), create: vi.fn(), update: vi.fn(), remove: vi.fn(), render: vi.fn() },
}));
vi.mock("../conversation-integration/conversation-integration.middleware", () => ({ sendSevenContext: vi.fn() }));

import router from "./quick-replies.routes";

type Handler = (req: Request, res: Response, next: NextFunction) => void;
interface RouteLayer { route?: { path: string; methods: Record<string, boolean>; stack: { handle: Handler }[] } }

function handlers(path: string, method: string): Handler[] {
  const layer = (router as Router as unknown as { stack: RouteLayer[] }).stack.find((l) => l.route?.path === path && l.route.methods[method]);
  if (!layer?.route) throw new Error(`no route ${method} ${path}`);
  return layer.route.stack.map((s) => s.handle);
}

/** Runs the two role guards in front of a management route. */
function roleStatus(path: string, method: string, orgRoles: string[]): number | undefined {
  let status: number | undefined;
  const res = { status: (c: number) => { status = c; return res; }, json: () => res } as unknown as Response;
  const req = { orgRole: orgRoles[0], orgRoles } as unknown as Request;
  for (const guard of handlers(path, method).slice(0, 2)) {
    let ok = false;
    guard(req, res, () => { ok = true; });
    if (!ok) break;
  }
  return status;
}

const MANAGEMENT: [string, string][] = [["/", "get"], ["/", "post"], ["/:id", "put"], ["/:id", "delete"]];

describe("management routes", () => {
  for (const [path, method] of MANAGEMENT) {
    it(`${method.toUpperCase()} ${path} refuses agents and homeworkers (even a manager who is also a homeworker)`, () => {
      expect(roleStatus(path, method, ["agent"])).toBe(403);
      expect(roleStatus(path, method, ["homeworker"])).toBe(403);
      expect(roleStatus(path, method, ["org_admin", "homeworker"])).toBe(403);
    });
    it(`${method.toUpperCase()} ${path} lets the three page roles through`, () => {
      for (const role of ["org_admin", "branch_manager", "platform_admin"]) expect(roleStatus(path, method, [role])).toBeUndefined();
    });
  }
});

describe("Inbox routes", () => {
  it("GET /available has no role guard in front of its validator and controller", () => {
    expect(handlers("/available", "get")).toHaveLength(2);
  });
  it("POST /:id/render is validated before the SendSeven context and has no role guard", () => {
    expect(handlers("/:id/render", "post")).toHaveLength(3);
  });
});
