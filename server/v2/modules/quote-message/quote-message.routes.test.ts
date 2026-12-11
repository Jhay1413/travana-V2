import { describe, it, expect, vi } from "vitest";
import type { NextFunction, Request, Response, Router } from "express";

vi.mock("./quote-message.controller", () => ({
  quoteMessageController: { get: vi.fn(), save: vi.fn(), render: vi.fn(), test: vi.fn() },
}));

import router from "./quote-message.routes";

type Handler = (req: Request, res: Response, next: NextFunction) => void;
interface RouteLayer { route?: { path: string; methods: Record<string, boolean>; stack: { handle: Handler }[] } }

function handlers(path: string, method: string): Handler[] {
  const layer = (router as Router as unknown as { stack: RouteLayer[] }).stack.find((l) => l.route?.path === path && l.route.methods[method]);
  if (!layer?.route) throw new Error(`no route ${method} ${path}`);
  return layer.route.stack.map((s) => s.handle);
}

// Runs the first two handlers (the role guards) and returns the refusal status, if any.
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

describe("quote-message route authorization", () => {
  for (const [method, path] of [["get", "/"], ["put", "/"], ["post", "/test"]] as const) {
    it(`${method.toUpperCase()} ${path} refuses agents, homeworkers and a manager who is also a homeworker`, () => {
      expect(roleStatus(path, method, ["agent"])).toBe(403);
      expect(roleStatus(path, method, ["homeworker"])).toBe(403);
      expect(roleStatus(path, method, ["org_admin", "homeworker"])).toBe(403);
    });
    it(`${method.toUpperCase()} ${path} lets the page roles through`, () => {
      for (const role of ["org_admin", "branch_manager", "platform_admin"]) expect(roleStatus(path, method, [role])).toBeUndefined();
    });
  }

  it("GET /render has no manager guard: its handlers are only the validator and the controller", () => {
    expect(handlers("/render", "get")).toHaveLength(2);
  });
});
