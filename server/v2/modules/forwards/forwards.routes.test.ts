import { describe, it, expect, vi } from "vitest";
import type { Request, Response, NextFunction } from "express";

vi.mock("./forwards.controller", () => ({
  forwardsController: { getOverview: vi.fn(), getUpcoming: vi.fn(), getMonthBookings: vi.fn(), exportCsv: vi.fn() },
}));

import router from "./forwards.routes";
import { forwardsController as c } from "./forwards.controller";

type Handler = (req: Request, res: Response, next: NextFunction) => unknown;
interface Layer { route?: { path: string; methods: Record<string, boolean>; stack: Array<{ handle: Handler }> }; handle: Handler }
const stack = router.stack as unknown as Layer[];
const guard = stack[0];

function run(orgRole: string) {
  const res = { status: vi.fn().mockReturnThis(), json: vi.fn().mockReturnThis() };
  const next = vi.fn();
  guard.handle({ orgRole, orgRoles: [orgRole] } as unknown as Request, res as unknown as Response, next);
  return { res, next };
}

describe("forwards routes", () => {
  it("installs the org-admin guard before every route", () => {
    expect(guard.route).toBeUndefined();
    expect(stack.slice(1).every((l) => l.route !== undefined)).toBe(true);
  });

  it("exposes exactly the four GET routes, no writes", () => {
    const defs = stack.slice(1).map((l) => `${Object.keys(l.route!.methods)[0]} ${l.route!.path}`);
    expect(defs).toEqual(["get /overview", "get /upcoming", "get /months/:month/bookings", "get /export"]);
  });

  it.each(["branch_manager", "agent", "homeworker", "social_media_manager", "referral_agent"])("403 for %s", (role) => {
    const { res, next } = run(role);
    expect(res.status).toHaveBeenCalledWith(403);
    expect(next).not.toHaveBeenCalled();
  });

  it.each(["org_admin", "platform_admin"])("allows %s", (role) => {
    expect(run(role).next).toHaveBeenCalledOnce();
  });

  it("ends each route at its controller, validating where input exists", () => {
    const chain = (p: string) => stack.find((l) => l.route?.path === p)!.route!.stack.map((s) => s.handle);
    expect(chain("/overview")).toEqual([c.getOverview]);
    expect(chain("/export")).toEqual([c.exportCsv]);
    expect(chain("/upcoming")).toHaveLength(2);
    expect(chain("/upcoming")[1]).toBe(c.getUpcoming);
    expect(chain("/months/:month/bookings")[1]).toBe(c.getMonthBookings);
  });

  it("rejects bad input with 400 before the controller", async () => {
    const chain = (p: string) => stack.find((l) => l.route?.path === p)!.route!.stack.map((s) => s.handle);
    const next = vi.fn();
    await chain("/upcoming")[0]({ body: {}, params: {}, query: { days: "99" } } as unknown as Request, {} as Response, next);
    expect(next).toHaveBeenCalledWith(expect.objectContaining({ statusCode: 400 }));
    const next2 = vi.fn();
    await chain("/months/:month/bookings")[0]({ body: {}, query: {}, params: { month: "2026-13" } } as unknown as Request, {} as Response, next2);
    expect(next2).toHaveBeenCalledWith(expect.objectContaining({ statusCode: 400 }));
  });
});
