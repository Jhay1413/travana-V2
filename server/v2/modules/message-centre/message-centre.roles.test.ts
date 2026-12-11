import { describe, it, expect, vi } from "vitest";
import type { NextFunction, Request, Response } from "express";
import { MESSAGE_CENTRE_PAGE_ROLES, messageCentrePageGuard } from "./message-centre.roles";

const run = (orgRoles: string[]): { status: number | null; nexted: boolean } => {
  const req = { orgRole: orgRoles[0], orgRoles } as unknown as Request;
  let status: number | null = null;
  const res = {
    status: (s: number) => { status = s; return { json: vi.fn() }; },
  } as unknown as Response;
  let nexted = false;
  const [first, second] = messageCentrePageGuard;
  first(req, res, (() => {
    second(req, res, (() => { nexted = true; }) as NextFunction);
  }) as NextFunction);
  return { status, nexted };
};

describe("messageCentrePageGuard", () => {
  it("lists the page roles", () => {
    expect(MESSAGE_CENTRE_PAGE_ROLES).toEqual(["org_admin", "branch_manager", "platform_admin"]);
  });
  it.each(["org_admin", "branch_manager", "platform_admin"])("allows %s", (role) => {
    expect(run([role])).toEqual({ status: null, nexted: true });
  });
  it("denies agents", () => {
    expect(run(["agent"])).toEqual({ status: 403, nexted: false });
  });
  it("denies a manager who is also a homeworker", () => {
    expect(run(["branch_manager", "homeworker"])).toEqual({ status: 403, nexted: false });
  });
});
