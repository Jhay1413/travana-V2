import { describe, it, expect, vi } from "vitest";
import type { Request, Response, NextFunction } from "express";

vi.mock("./organization-overview.controller", () => ({
  organizationOverviewController: { getStats: vi.fn(), getAgentsPerformance: vi.fn(), getBranchesPerformance: vi.fn() },
}));
vi.mock("./organization-overview-team.controller", () => ({
  organizationOverviewTeamController: {
    getHeadline: vi.fn(), getTeamSales: vi.fn(), exportTeamSales: vi.fn(), getProfitTrend: vi.fn(), getTeamActivity: vi.fn(),
  },
}));

import router from "./organization-overview.routes";
import { organizationOverviewTeamController as team } from "./organization-overview-team.controller";

type Handler = (req: Request, res: Response, next: NextFunction) => unknown;
interface Layer {
  route?: { path: string; methods: Record<string, boolean>; stack: Array<{ handle: Handler }> };
}

const layers = router.stack as unknown as Layer[];

function handlers(path: string): Handler[] {
  const layer = layers.find((l) => l.route?.path === path && l.route.methods.get);
  if (!layer?.route) throw new Error(`no route GET ${path}`);
  return layer.route.stack.map((s) => s.handle);
}

function guard(path: string, orgRole: string) {
  const res = { status: vi.fn().mockReturnThis(), json: vi.fn().mockReturnThis() };
  const next = vi.fn();
  handlers(path)[0]({ orgRole, orgRoles: [orgRole] } as unknown as Request, res as unknown as Response, next);
  return { res, next };
}

const ROUTES: Array<[string, unknown]> = [
  ["/headline", team.getHeadline],
  ["/team-sales", team.getTeamSales],
  ["/team-sales/export", team.exportTeamSales],
  ["/profit-trend", team.getProfitTrend],
  ["/team-activity", team.getTeamActivity],
];

describe.each(ROUTES)("GET %s", (path, controllerFn) => {
  it.each(["branch_manager", "agent", "homeworker", "social_media_manager", "referral_agent"])("returns 403 for %s", (role) => {
    const { res, next } = guard(path, role);
    expect(res.status).toHaveBeenCalledWith(403);
    expect(next).not.toHaveBeenCalled();
  });

  it.each(["org_admin", "platform_admin"])("lets %s through to validation", (role) => {
    const { res, next } = guard(path, role);
    expect(res.status).not.toHaveBeenCalled();
    expect(next).toHaveBeenCalledOnce();
  });

  it("validates before the controller and ends at the right handler", () => {
    const chain = handlers(path);
    expect(chain).toHaveLength(3); // role guard, validator, controller
    expect(chain[2]).toBe(controllerFn);
  });
});

describe("validation runs before the controller", () => {
  it("rejects a bad branchId on the export route with 400", async () => {
    const next = vi.fn();
    await handlers("/team-sales/export")[1]({ body: {}, params: {}, query: { branchId: "nope" } } as unknown as Request, {} as Response, next);
    expect(next).toHaveBeenCalledWith(expect.objectContaining({ statusCode: 400 }));
  });
});
