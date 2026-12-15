import { describe, expect, it, vi } from "vitest";
import type { Request, Response, NextFunction } from "express";

vi.mock("./daily-brief.controller", () => ({ dailyBriefController: { getBrief: vi.fn(), tickPoint: vi.fn() } }));

import router from "./daily-brief.routes";
import { dailyBriefController as controller } from "./daily-brief.controller";

type Handler = (req: Request, res: Response, next: NextFunction) => unknown;
interface Layer {
  route?: { path: string; methods: Record<string, boolean>; stack: Array<{ handle: Handler }> };
}

const layers = router.stack as unknown as Layer[];

function handlers(method: "get" | "put", path: string): Handler[] {
  const layer = layers.find((l) => l.route?.path === path && l.route.methods[method]);
  if (!layer?.route) throw new Error(`no route ${method} ${path}`);
  return layer.route.stack.map((s) => s.handle);
}

function guard(method: "get" | "put", path: string, orgRole: string) {
  const res = { status: vi.fn().mockReturnThis(), json: vi.fn().mockReturnThis() };
  const next = vi.fn();
  handlers(method, path)[0]({ orgRole, orgRoles: [orgRole] } as unknown as Request, res as unknown as Response, next);
  return { res, next };
}

const ROUTES: Array<["get" | "put", string, unknown]> = [
  ["get", "/", controller.getBrief],
  ["put", "/meeting/:pointKey", controller.tickPoint],
];

describe.each(ROUTES)("%s %s", (method, path, controllerFn) => {
  it.each(["branch_manager", "agent", "homeworker", "social_media_manager", "referral_agent"])("returns 403 for %s", (role) => {
    const { res, next } = guard(method, path, role);
    expect(res.status).toHaveBeenCalledWith(403);
    expect(next).not.toHaveBeenCalled();
  });

  it.each(["org_admin", "platform_admin"])("lets %s through to validation", (role) => {
    const { res, next } = guard(method, path, role);
    expect(res.status).not.toHaveBeenCalled();
    expect(next).toHaveBeenCalledOnce();
  });

  it("validates before the controller", () => {
    const chain = handlers(method, path);
    expect(chain).toHaveLength(3);
    expect(chain[2]).toBe(controllerFn);
  });
});

async function validate(method: "get" | "put", path: string, req: Partial<Request>) {
  const next = vi.fn();
  await handlers(method, path)[1]({ body: {}, params: {}, query: {}, ...req } as Request, {} as Response, next);
  return next;
}

describe("validation", () => {
  it("accepts the three scope shapes and both days", async () => {
    for (const scope of ["agency", "homeworkers", "branch:11111111-1111-4111-8111-111111111111"]) {
      expect(await validate("get", "/", { query: { day: "today", scope } })).toHaveBeenCalledWith();
    }
    expect(await validate("get", "/", { query: { day: "yesterday" } })).toHaveBeenCalledWith();
    expect(await validate("get", "/", { query: {} })).toHaveBeenCalledWith();
  });

  it("rejects an unknown day or scope with 400", async () => {
    expect(await validate("get", "/", { query: { day: "tomorrow" } })).toHaveBeenCalledWith(expect.objectContaining({ statusCode: 400 }));
    expect(await validate("get", "/", { query: { scope: "branch:not-a-uuid" } })).toHaveBeenCalledWith(expect.objectContaining({ statusCode: 400 }));
    expect(await validate("get", "/", { query: { scope: "everything" } })).toHaveBeenCalledWith(expect.objectContaining({ statusCode: 400 }));
  });

  it("checks the tick body", async () => {
    const ok = await validate("put", "/meeting/:pointKey", { params: { pointKey: "win:abc" }, body: { date: "2026-12-14", ticked: true } });
    expect(ok).toHaveBeenCalledWith();
    const badDate = await validate("put", "/meeting/:pointKey", { params: { pointKey: "target" }, body: { date: "14/12/2026", ticked: true } });
    expect(badDate).toHaveBeenCalledWith(expect.objectContaining({ statusCode: 400 }));
    const badFlag = await validate("put", "/meeting/:pointKey", { params: { pointKey: "target" }, body: { date: "2026-12-14", ticked: "yes" } });
    expect(badFlag).toHaveBeenCalledWith(expect.objectContaining({ statusCode: 400 }));
    const badKey = await validate("put", "/meeting/:pointKey", { params: { pointKey: "a b" }, body: { date: "2026-12-14", ticked: false } });
    expect(badKey).toHaveBeenCalledWith(expect.objectContaining({ statusCode: 400 }));
  });
});
