import type { AddressInfo } from "node:net";
import type { Server } from "node:http";
import express from "express";
import type { NextFunction, Request, Response } from "express";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

// Runs the REAL organization router (real requireOrgRole guards, real validate(), real member controller)
// with the request scope faked from headers and the services mocked, to lock who may call the two
// team endpoints and the response envelope.

vi.mock("../../config/database", () => ({ db: {} }));
vi.mock("../../middlewares/auth", () => ({
  isAuthenticated: (_req: Request, _res: Response, next: NextFunction) => next(),
}));
vi.mock("../../middlewares/org-branch-scope", () => ({
  orgBranchScope: (req: Request, _res: Response, next: NextFunction) => {
    const h = req.headers;
    req.orgId = typeof h["x-org"] === "string" ? h["x-org"] : "o1";
    req.orgRole = String(h["x-role"] ?? "");
    req.orgRoles = [req.orgRole] as never;
    req.branchId = typeof h["x-branch"] === "string" ? h["x-branch"] : null;
    req.branchType = (h["x-branch-type"] as "shop" | "homeworker" | undefined) ?? null;
    next();
  },
}));
vi.mock("./organization.controller", () => ({ organizationController: new Proxy({}, { get: () => (_q: unknown, r: Response) => r.json({}) }) }));
vi.mock("./organization-member.service", () => ({ orgMemberService: { setSells: vi.fn() } }));
vi.mock("./organization-member-removal.service", () => ({ organizationMemberRemovalService: {} }));
vi.mock("./organization-seat.service", () => ({ organizationSeatService: {} }));
vi.mock("./organization-team.service", () => ({
  DEFAULT_TEAM_HISTORY_LIMIT: 6,
  organizationTeamService: { getOverview: vi.fn(), getHistory: vi.fn() },
}));

import { errorHandler } from "../../middlewares/error.middleware";
import { organizationTeamService } from "./organization-team.service";
import organizationRouter from "./organization.routes";
import { orgMemberService } from "./organization-member.service";

const OVERVIEW = { today: "2026-12-08", members: [{ userId: "u1", lastActiveAt: null, leaveUntil: null }], shops: [] };
const HISTORY = { items: [] };

let server: Server;
let base: string;

beforeAll(() => {
  const app = express();
  app.use(express.json());
  app.use("/api/v2/organizations", organizationRouter);
  app.use(errorHandler);
  server = app.listen(0);
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/v2/organizations`;
});

afterAll(() => {
  server.close();
});

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(organizationTeamService.getOverview).mockResolvedValue(OVERVIEW);
  vi.mocked(organizationTeamService.getHistory).mockResolvedValue(HISTORY);
});

async function get(path: string, headers: Record<string, string>) {
  const res = await fetch(`${base}${path}`, { headers });
  return { status: res.status, body: (await res.json()) as Record<string, unknown> };
}

describe("GET /me/team-overview guards", () => {
  it.each(["agent", "homeworker", "social_media_manager", "referral_agent", ""])("%s gets 403 and the service is not called", async (role) => {
    const { status } = await get("/me/team-overview", { "x-role": role });
    expect(status).toBe(403);
    expect(organizationTeamService.getOverview).not.toHaveBeenCalled();
  });

  it.each(["org_admin", "platform_admin", "branch_manager"])("%s gets 200 in the standard envelope", async (role) => {
    const { status, body } = await get("/me/team-overview", { "x-role": role });
    expect(status).toBe(200);
    expect(body).toEqual({ success: true, message: "Success", data: OVERVIEW });
  });

  it("passes the caller's scope to the service (manager's shop included)", async () => {
    await get("/me/team-overview", { "x-role": "branch_manager", "x-branch": "s1", "x-branch-type": "shop" });
    expect(organizationTeamService.getOverview).toHaveBeenCalledWith({
      orgId: "o1", orgRole: "branch_manager", branchId: "s1", branchType: "shop",
    });
  });

  it("a platform admin with no organisation gets 403", async () => {
    const { status, body } = await get("/me/team-overview", { "x-role": "platform_admin", "x-org": "" });
    expect(status).toBe(403);
    expect(body).toMatchObject({ code: "NO_ORGANISATION", message: "No organisation context" });
    expect(organizationTeamService.getOverview).not.toHaveBeenCalled();
  });
});

describe("GET /me/team-history guards", () => {
  it.each(["agent", "homeworker", "social_media_manager", "referral_agent", "branch_manager", ""])("%s gets 403 and the service is not called", async (role) => {
    const { status } = await get("/me/team-history", { "x-role": role });
    expect(status).toBe(403);
    expect(organizationTeamService.getHistory).not.toHaveBeenCalled();
  });

  it.each(["org_admin", "platform_admin"])("%s gets 200 in the standard envelope", async (role) => {
    const { status, body } = await get("/me/team-history", { "x-role": role });
    expect(status).toBe(200);
    expect(body).toEqual({ success: true, message: "Success", data: HISTORY });
  });

  it("a platform admin with no organisation gets 403", async () => {
    const { status, body } = await get("/me/team-history", { "x-role": "platform_admin", "x-org": "" });
    expect(status).toBe(403);
    expect(body).toMatchObject({ code: "NO_ORGANISATION" });
    expect(organizationTeamService.getHistory).not.toHaveBeenCalled();
  });

  it("defaults the limit to 6 and forwards a valid limit as a number", async () => {
    await get("/me/team-history", { "x-role": "org_admin" });
    await get("/me/team-history?limit=12", { "x-role": "org_admin" });
    expect(vi.mocked(organizationTeamService.getHistory).mock.calls).toEqual([["o1", 6], ["o1", 12]]);
  });

  it.each(["0", "51", "-1", "abc", "1.5", ""])("rejects limit=%s with 400", async (limit) => {
    const { status } = await get(`/me/team-history?limit=${limit}`, { "x-role": "org_admin" });
    expect(status).toBe(400);
    expect(organizationTeamService.getHistory).not.toHaveBeenCalled();
  });

  it("rejects a repeated limit parameter with 400", async () => {
    const { status } = await get("/me/team-history?limit=1&limit=2", { "x-role": "org_admin" });
    expect(status).toBe(400);
  });

  it("accepts the 1 and 50 boundaries", async () => {
    expect((await get("/me/team-history?limit=1", { "x-role": "org_admin" })).status).toBe(200);
    expect((await get("/me/team-history?limit=50", { "x-role": "org_admin" })).status).toBe(200);
  });
});

describe("PUT /me/members/:userId/sells", () => {
  async function put(body: unknown, role: string) {
    const res = await fetch(`${base}/me/members/u2/sells`, {
      method: "PUT",
      headers: { "content-type": "application/json", "x-role": role },
      body: JSON.stringify(body),
    });
    return { status: res.status, body: (await res.json()) as Record<string, unknown> };
  }

  it.each(["branch_manager", "agent", "homeworker", "social_media_manager", "referral_agent", ""])("%s gets 403 and the service is not called", async (role) => {
    expect((await put({ sells: true }, role)).status).toBe(403);
    expect(orgMemberService.setSells).not.toHaveBeenCalled();
  });

  it.each([{}, { sells: "yes" }, { sells: 1 }, { sells: true, orgRole: "org_admin" }])("400s the body %j", async (body) => {
    expect((await put(body, "org_admin")).status).toBe(400);
    expect(orgMemberService.setSells).not.toHaveBeenCalled();
  });
});
