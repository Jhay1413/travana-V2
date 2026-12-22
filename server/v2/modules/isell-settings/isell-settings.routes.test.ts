import { describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { NextFunction, Request, Response } from "express";

vi.mock("./isell-settings.controller", () => ({ isellSettingsController: { ownerView: vi.fn() } }));
vi.mock("./isell-credentials.controller", () => ({ isellCredentialsController: { get: vi.fn(), save: vi.fn(), remove: vi.fn(), testLogin: vi.fn() } }));

import router from "./isell-settings.routes";
import { noResponseLog } from "../../middlewares/no-response-log";

type Handler = (req: Request, res: Response, next: NextFunction) => unknown;
interface Layer {
  handle: Handler;
  route?: { path: string; methods: Record<string, boolean> };
}
const layers = router.stack as unknown as Layer[];
const guard = layers.find((l) => !l.route)?.handle as Handler;

function run(orgRole: string) {
  const res = { status: vi.fn().mockReturnThis(), json: vi.fn().mockReturnThis() };
  const next = vi.fn();
  guard({ orgRole } as Request, res as unknown as Response, next);
  return { res, next };
}

describe("owner iSell settings route", () => {
  it("is owner only", () => {
    for (const role of ["agent", "branch_manager", "homeworker", "social_media_manager", "referral_agent"]) {
      const { res, next } = run(role);
      expect(res.status).toHaveBeenCalledWith(403);
      expect(next).not.toHaveBeenCalled();
    }
    expect(run("org_admin").next).toHaveBeenCalledOnce();
  });

  it("lets an owner read the settings and manage ONLY the agency's own iSell login: no route changes the mode or the connection", () => {
    const routes = layers.filter((l) => l.route).map((l) => `${Object.keys(l.route!.methods).join(",").toUpperCase()} ${l.route!.path}`);
    expect(routes).toEqual(["GET /", "GET /credentials", "PUT /credentials", "DELETE /credentials", "POST /test-login"]);
  });

  it("keeps its reply out of the request log, and is mounted behind the staff auth chain", () => {
    expect(layers.filter((l) => !l.route).map((l) => l.handle)).toContain(noResponseLog);
    const source = readFileSync(join(__dirname, "../../routes/index.ts"), "utf8");
    const line = source.split("\n").find((l) => l.includes("router.use('/isell-settings'")) ?? "";
    expect(line).toContain("...auth");
  });
});
