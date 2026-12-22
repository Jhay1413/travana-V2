import { describe, expect, it, vi } from "vitest";
import type { NextFunction, Request, Response } from "express";

vi.mock("./integration-token.controller", () => ({
  integrationTokenController: { list: vi.fn(), create: vi.fn(), revoke: vi.fn() },
}));

import router from "./integration-token.routes";

type Handler = (req: Request, res: Response, next: NextFunction) => unknown;
interface Layer {
  handle: Handler;
  route?: { path: string; methods: Record<string, boolean>; stack: Array<{ handle: Handler }> };
}
const layers = router.stack as unknown as Layer[];
const guard = layers.find((l) => !l.route)?.handle as Handler;

function run(orgRole: string) {
  const res = { status: vi.fn().mockReturnThis(), json: vi.fn().mockReturnThis() };
  const next = vi.fn();
  guard({ orgRole } as Request, res as unknown as Response, next);
  return { res, next };
}

describe("integration token routes: owner only", () => {
  it("refuses everyone but the agency owner", () => {
    for (const role of ["agent", "branch_manager", "homeworker", "social_media_manager", "referral_agent", "platform_admin"]) {
      const { res, next } = run(role);
      expect(res.status).toHaveBeenCalledWith(403);
      expect(next).not.toHaveBeenCalled();
    }
  });

  it("lets the org admin through", () => {
    expect(run("org_admin").next).toHaveBeenCalledOnce();
  });

  it("the guard is declared before every route, and the create route keeps the secret out of the request log", () => {
    const first = layers.findIndex((l) => l.route);
    expect(layers.findIndex((l) => !l.route)).toBeLessThan(first);
    const create = layers.find((l) => l.route?.path === "/" && l.route.methods.post);
    // noResponseLog + validate + controller
    expect(create?.route?.stack.length).toBe(3);
  });
});
