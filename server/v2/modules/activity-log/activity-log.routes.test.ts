import { describe, it, expect, vi } from "vitest";
import type { Request, Response, NextFunction } from "express";

vi.mock("./activity-log.controller", () => ({ activityLogController: { list: vi.fn(), options: vi.fn() } }));

import router from "./activity-log.routes";
import { activityLogController as c } from "./activity-log.controller";
import { REFERRAL_AGENT_ALLOWED_MOUNTS, REFERRAL_AGENT_ALLOWED_PATHS } from "../../middlewares/auth/referral-allowed-mounts";

type Handler = (req: Request, res: Response, next: NextFunction) => unknown;
interface Layer { route?: { path: string; methods: Record<string, boolean>; stack: Array<{ handle: Handler }> }; handle: Handler }
const stack = router.stack as unknown as Layer[];
const routes = stack.filter((l) => l.route);

function run(handler: Handler, orgRole: string) {
  const res = { status: vi.fn().mockReturnThis(), json: vi.fn().mockReturnThis() };
  const next = vi.fn();
  handler({ orgRole, orgRoles: [orgRole] } as unknown as Request, res as unknown as Response, next);
  return { res, next };
}

describe("activity log routes", () => {
  it("exposes exactly the list and the filter options, both GET, validated and ending at the controller", () => {
    expect(routes.map((l) => `${Object.keys(l.route!.methods)[0]} ${l.route!.path}`)).toEqual(["get /", "get /options"]);
    expect(routes[0]!.route!.stack).toHaveLength(2);
    expect(routes[0]!.route!.stack[1]!.handle).toBe(c.list);
    expect(routes[1]!.route!.stack[1]!.handle).toBe(c.options);
  });
  it("the first layer is the role guard: agency owners and platform admins in, everyone else 403", () => {
    expect(stack[0]!.route).toBeUndefined();
    for (const role of ["org_admin", "platform_admin"]) expect(run(stack[0]!.handle, role).next).toHaveBeenCalledOnce();
    for (const role of ["branch_manager", "agent", "homeworker", "referral_agent", "social_media_manager", ""]) {
      const { res, next } = run(stack[0]!.handle, role);
      expect(next).not.toHaveBeenCalled();
      expect(res.status).toHaveBeenCalledWith(403);
    }
  });
  it("is not on the referral agents' allow-list", () => {
    expect(REFERRAL_AGENT_ALLOWED_MOUNTS).not.toContain("activity-log");
    expect(REFERRAL_AGENT_ALLOWED_PATHS.some((p) => p.includes("activity-log"))).toBe(false);
  });
});
