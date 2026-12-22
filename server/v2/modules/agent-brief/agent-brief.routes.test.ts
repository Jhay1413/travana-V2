import { describe, expect, it, vi } from "vitest";
import type { Request, Response, NextFunction } from "express";

vi.mock("./agent-brief.controller", () => ({ agentBriefController: { getBrief: vi.fn(), getNote: vi.fn(), saveNote: vi.fn() } }));

import router from "./agent-brief.routes";
import { agentBriefController as controller } from "./agent-brief.controller";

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
  ["get", "/:userId", controller.getBrief],
  ["get", "/:userId/notes", controller.getNote],
  ["put", "/:userId/notes", controller.saveNote],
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
  it("accepts both days and a plain user id", async () => {
    expect(await validate("get", "/:userId", { params: { userId: "u1" } as never, query: { day: "yesterday" } })).toHaveBeenCalledWith();
    expect(await validate("get", "/:userId", { params: { userId: "u1" } as never, query: {} })).toHaveBeenCalledWith();
  });

  it("rejects an unknown day and a bad id with 400", async () => {
    expect(await validate("get", "/:userId", { params: { userId: "u1" } as never, query: { day: "tomorrow" } })).toHaveBeenCalledWith(expect.objectContaining({ statusCode: 400 }));
    expect(await validate("get", "/:userId", { params: { userId: "a b" } as never, query: {} })).toHaveBeenCalledWith(expect.objectContaining({ statusCode: 400 }));
  });

  it("checks the note body", async () => {
    expect(await validate("put", "/:userId/notes", { params: { userId: "u1" } as never, body: { body: "ok" } })).toHaveBeenCalledWith();
    expect(await validate("put", "/:userId/notes", { params: { userId: "u1" } as never, body: { body: "x".repeat(5001) } })).toHaveBeenCalledWith(expect.objectContaining({ statusCode: 400 }));
    expect(await validate("put", "/:userId/notes", { params: { userId: "u1" } as never, body: {} })).toHaveBeenCalledWith(expect.objectContaining({ statusCode: 400 }));
  });
});
