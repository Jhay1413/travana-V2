import { describe, it, expect, vi } from "vitest";
import type { Request, Response } from "express";
import { settingsWriteGuard } from "./settings-write-guard";

function run(method: string, path: string, orgRoles: string[]) {
  const req = { method, path, orgRoles, orgRole: orgRoles[0] } as unknown as Request;
  const res = { status: vi.fn(), json: vi.fn() };
  res.status.mockReturnValue(res);
  const next = vi.fn();
  settingsWriteGuard(req, res as unknown as Response, next);
  return { res, next };
}

describe("settingsWriteGuard", () => {
  it.each(["agent", "branch_manager", "homeworker", "referral_agent", "social_media_manager"])(
    "lets %s read any settings route",
    (role) => {
      expect(run("GET", "/airports", [role]).next).toHaveBeenCalledOnce();
      expect(run("GET", "/destinations/abc", [role]).next).toHaveBeenCalledOnce();
    },
  );

  it.each([
    ["POST", "/airports"],
    ["PATCH", "/destinations/abc"],
    ["DELETE", "/destinations/abc"],
    ["PATCH", "/parks/abc"],
    ["DELETE", "/parks/abc"],
    ["PATCH", "/accommodations/abc"],
    ["POST", "/cruise/lines"],
    ["DELETE", "/deletion-codes/abc"],
    ["PUT", "/resorts/abc"],
    ["POST", "/tags"],
  ])("refuses an agent on %s %s with 403", (method, path) => {
    const { res, next } = run(method, path, ["agent"]);
    expect(next).not.toHaveBeenCalled();
    expect(res.status).toHaveBeenCalledWith(403);
  });

  it("lets a platform admin write anywhere", () => {
    expect(run("POST", "/airports", ["platform_admin"]).next).toHaveBeenCalledOnce();
    expect(run("PATCH", "/accommodations/abc", ["platform_admin"]).next).toHaveBeenCalledOnce();
    expect(run("DELETE", "/destinations/abc", ["platform_admin"]).next).toHaveBeenCalledOnce();
  });

  it.each([
    ["PUT", "/resorts/abc"],
    ["PATCH", "/accommodations/abc"],
    ["DELETE", "/accommodations/abc"],
    ["DELETE", "/cruise/ships/abc"],
    ["POST", "/airports"],
    ["POST", "/cruise/lines"],
    ["POST", "/tags"],
  ])("refuses an agency owner on %s %s with 403 (the catalogue is Super Admin only)", (method, path) => {
    const { res, next } = run(method, path, ["org_admin"]);
    expect(next).not.toHaveBeenCalled();
    expect(res.status).toHaveBeenCalledWith(403);
  });

  it("still lets an agency owner quick-add from a form", () => {
    expect(run("POST", "/accommodations", ["org_admin"]).next).toHaveBeenCalledOnce();
  });

  it("checks the full role union, so a platform admin role held below the primary still passes", () => {
    expect(run("POST", "/airports", ["agent", "platform_admin"]).next).toHaveBeenCalledOnce();
    expect(run("POST", "/airports", ["agent", "org_admin"]).res.status).toHaveBeenCalledWith(403);
  });

  it.each([
    "/accommodations",
    "/board-basis",
    "/countries",
    "/destinations",
    "/lodges",
    "/parks",
    "/resorts",
    "/room-types/",
  ])("keeps the %s quick-add open to agents, managers and homeworkers", (path) => {
    for (const role of ["agent", "branch_manager", "homeworker"]) {
      expect(run("POST", path, [role]).next).toHaveBeenCalledOnce();
    }
  });

  it("keeps quick-add closed to roles that never use those forms", () => {
    expect(run("POST", "/destinations", ["referral_agent"]).res.status).toHaveBeenCalledWith(403);
    expect(run("POST", "/destinations", ["social_media_manager"]).res.status).toHaveBeenCalledWith(403);
  });

  it("allows only creation on the quick-add routes, not edits or deletes", () => {
    expect(run("PATCH", "/resorts/abc", ["agent"]).res.status).toHaveBeenCalledWith(403);
    expect(run("DELETE", "/lodges/abc", ["agent"]).res.status).toHaveBeenCalledWith(403);
  });

  it.each(["agent", "branch_manager", "homeworker"])("refuses %s on tag rename and delete (admin-only)", (role) => {
    expect(run("PATCH", "/tags/abc", [role]).res.status).toHaveBeenCalledWith(403);
    expect(run("DELETE", "/tags/abc", [role]).res.status).toHaveBeenCalledWith(403);
    expect(run("POST", "/tags", [role]).res.status).toHaveBeenCalledWith(403);
  });

  it("lets only the platform admin rename and delete a tag", () => {
    expect(run("PATCH", "/tags/abc", ["platform_admin"]).next).toHaveBeenCalledOnce();
    expect(run("DELETE", "/tags/abc", ["platform_admin"]).next).toHaveBeenCalledOnce();
    expect(run("DELETE", "/tags/abc", ["org_admin"]).res.status).toHaveBeenCalledWith(403);
  });

  it("fails closed when no role is set", () => {
    expect(run("POST", "/airports", []).res.status).toHaveBeenCalledWith(403);
  });
});
