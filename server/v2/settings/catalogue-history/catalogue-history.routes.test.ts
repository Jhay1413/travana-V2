import { describe, expect, it, vi } from "vitest";
import type { Request, Response } from "express";
import { platformAdminOnly } from "./catalogue-history.routes";

function run(orgRoles: string[]) {
  const req = { orgRoles, orgRole: orgRoles[0] } as unknown as Request;
  const res = { status: vi.fn(), json: vi.fn() };
  res.status.mockReturnValue(res);
  const next = vi.fn();
  platformAdminOnly(req, res as unknown as Response, next);
  return { res, next };
}

describe("platformAdminOnly (the change log)", () => {
  it("lets a platform admin through", () => {
    expect(run(["platform_admin"]).next).toHaveBeenCalledOnce();
  });
  it.each(["org_admin", "branch_manager", "agent", "homeworker"])("refuses %s with 403 (an impersonating Super Admin is org_admin)", (role) => {
    const { res, next } = run([role]);
    expect(next).not.toHaveBeenCalled();
    expect(res.status).toHaveBeenCalledWith(403);
  });
  it("fails closed with no roles", () => {
    expect(run([]).res.status).toHaveBeenCalledWith(403);
  });
});
