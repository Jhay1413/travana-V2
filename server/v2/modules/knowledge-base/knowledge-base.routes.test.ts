import { describe, it, expect, vi } from "vitest";

const { stub } = vi.hoisted(() => ({ stub: () => new Proxy({}, { get: () => () => undefined }) }));
vi.mock("./knowledge-base.controller", () => ({ knowledgeBaseController: stub() }));

import router from "./knowledge-base.routes";

interface Layer {
  handle: (...args: unknown[]) => void;
  route?: { path: string };
}
const stack = (router as unknown as { stack: Layer[] }).stack;

describe("agency-side knowledge-base routes (the knowledge base belongs to the Super Admin)", () => {
  const guard = stack.find((l) => !l.route)!.handle;

  function run(orgRole: string): boolean {
    const res = { status: vi.fn(), json: vi.fn() };
    res.status.mockReturnValue(res);
    const next = vi.fn();
    guard({ orgRole }, res, next);
    return next.mock.calls.length === 1;
  }

  it("installs one router-wide guard before any route", () => {
    expect(stack.findIndex((l) => !l.route)).toBe(0);
    expect(stack.filter((l) => l.route).length).toBe(4);
  });

  it("refuses an agency owner, staff and an impersonating Super Admin (org_admin in scope)", () => {
    // (the guard ignores the role: it is the same for everyone)
    for (const role of ["org_admin", "branch_manager", "agent", "homeworker"]) expect(run(role), role).toBe(false);
  });

  it("refuses a platform_admin scope too (a non-impersonating Super Admin has no agency; use /platform-admin/organizations/:id)", () => {
    expect(run("platform_admin")).toBe(false);
  });
});
