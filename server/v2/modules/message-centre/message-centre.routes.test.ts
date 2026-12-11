import { describe, it, expect, vi } from "vitest";
import type { NextFunction, Request, Response, Router } from "express";

vi.mock("./message-centre.controller", () => ({ messageCentreController: { overview: vi.fn() } }));

import router from "./message-centre.routes";

type Handler = (req: Request, res: Response, next: NextFunction) => void;
interface Layer { route?: { path: string; methods: Record<string, boolean> }; handle: Handler }
const stack = (router as Router as unknown as { stack: Layer[] }).stack;

function statusFor(orgRoles: string[]): number | undefined {
  const firstRoute = stack.findIndex((l) => l.route);
  expect(firstRoute).toBeGreaterThan(0);
  let status: number | undefined;
  const res = { status: (c: number) => { status = c; return res; }, json: () => res } as unknown as Response;
  const req = { orgRole: orgRoles[0], orgRoles } as unknown as Request;
  for (const l of stack.slice(0, firstRoute)) {
    let ok = false;
    l.handle(req, res, () => { ok = true; });
    if (!ok) break;
  }
  return status;
}

describe("message-centre routes", () => {
  it("serves only GET /overview", () => {
    const routes = stack.filter((l) => l.route).map((l) => `${Object.keys(l.route?.methods ?? {})[0]} ${l.route?.path}`);
    expect(routes).toEqual(["get /overview"]);
  });
  it("403s agents and homeworkers; lets managers in", () => {
    expect(statusFor(["agent"])).toBe(403);
    expect(statusFor(["org_admin", "homeworker"])).toBe(403);
    for (const role of ["org_admin", "branch_manager", "platform_admin"]) expect(statusFor([role])).toBeUndefined();
  });
});
