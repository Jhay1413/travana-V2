import { describe, it, expect, vi } from "vitest";
import type { NextFunction, Request, Response, Router } from "express";

vi.mock("./message-templates.controller", () => {
  const h = vi.fn();
  return { messageTemplatesController: { list: h, sync: h, createDraft: h, updateDraft: h, deleteDraft: h, submit: h, setLiveDetails: h, removeLive: h } };
});

import router from "./message-templates.routes";

type Handler = (req: Request, res: Response, next: NextFunction) => void;
interface Layer { route?: { path: string; methods: Record<string, boolean> }; handle: Handler }
const stack = (router as Router as unknown as { stack: Layer[] }).stack;

function guards(): Handler[] {
  const firstRoute = stack.findIndex((l) => l.route);
  expect(firstRoute).toBeGreaterThan(0);
  return stack.slice(0, firstRoute).map((l) => l.handle);
}

function statusFor(orgRoles: string[]): number | undefined {
  let status: number | undefined;
  const res = { status: (c: number) => { status = c; return res; }, json: () => res } as unknown as Response;
  const req = { orgRole: orgRoles[0], orgRoles } as unknown as Request;
  for (const g of guards()) {
    let ok = false;
    g(req, res, () => { ok = true; });
    if (!ok) break;
  }
  return status;
}

describe("message-templates routes", () => {
  it("403s agents and homeworkers (even a manager who is also a homeworker); lets managers in", () => {
    expect(statusFor(["agent"])).toBe(403);
    expect(statusFor(["homeworker"])).toBe(403);
    expect(statusFor(["org_admin", "homeworker"])).toBe(403);
    for (const role of ["org_admin", "branch_manager", "platform_admin"]) expect(statusFor([role])).toBeUndefined();
  });

  it("registers exactly the six contract endpoints plus draft and live maintenance", () => {
    const routes = stack.filter((l) => l.route).map((l) => `${Object.keys(l.route?.methods ?? {})[0]} ${l.route?.path}`);
    expect(routes).toEqual([
      "get /", "post /sync", "post /drafts", "put /drafts/:draftId", "delete /drafts/:draftId",
      "post /drafts/:draftId/submit", "put /live/:templateId/details", "delete /live/:templateId",
    ]);
  });
});
