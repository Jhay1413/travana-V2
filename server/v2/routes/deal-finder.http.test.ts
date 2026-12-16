import { describe, it, expect, vi, beforeAll, afterAll, beforeEach } from "vitest";
import type { AddressInfo } from "node:net";
import type { Server } from "node:http";

// Real HTTP stack: the REAL v2 router with its real mount order and real auth chain (isAuthenticated, orgBranchScope,
// requireDealFinder, requirePlatformAdmin). Only the user lookup and the Deal finder services are replaced, so
// nothing reaches the database, S3 or the scraper's hosts.
const mocks = vi.hoisted(() => ({
  getUser: vi.fn(),
  list: vi.fn(),
  adminList: vi.fn(),
  touch: vi.fn(),
  updateUser: vi.fn(),
}));
vi.mock("../middlewares/auth/storage", () => ({ authStorage: { getUser: mocks.getUser, updateUser: mocks.updateUser } }));
// What the /api/auth self-service routes look up: a deal finder has no membership and no organisation.
vi.mock("../modules/branch-member/branch-member.repository", () => ({
  branchMemberRepository: { findActiveContextByUserId: vi.fn().mockResolvedValue(undefined), findStandingByUserId: vi.fn().mockResolvedValue({ total: 0, active: 0 }) },
}));
vi.mock("../modules/organization/organization.repository", () => ({ organizationRepository: { findById: vi.fn().mockResolvedValue(null) } }));
vi.mock("../modules/user/user-activity.service", () => ({ userActivityService: { touch: mocks.touch } }));
vi.mock("../modules/deal-finder/deal-finder.service", () => ({ dealFinderService: { list: mocks.list } }));
vi.mock("../modules/deal-finder/deal-finder-admin.service", () => ({ dealFinderAdminService: { list: mocks.adminList } }));

import express from "express";
import v2Routes from "./index";
import { registerAuthRoutes } from "../middlewares/auth/require-auth";

let server: Server;
let origin = "";

type Who = "none" | "deal-finder" | "banned-deal-finder" | "staff" | "platform-admin";
const USERS: Record<Exclude<Who, "none">, Record<string, unknown>> = {
  "deal-finder": { id: "df-1", role: "deal_finder", banned: false, orgId: null, orgRole: null },
  "banned-deal-finder": { id: "df-2", role: "deal_finder", banned: true },
  // Even with an org id on the row a deal finder must never reach a staff mount.
  staff: { id: "st-1", role: "Agent", banned: false, orgId: "org-1", orgRole: "agent" },
  "platform-admin": { id: "pa-1", role: "platform_admin", banned: false },
};

async function call(who: Who, method: string, url: string, body?: unknown) {
  const res = await fetch(origin + url, {
    method,
    headers: { "Content-Type": "application/json", "x-test-user": who },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  let json: Record<string, unknown> | null = null;
  try {
    json = text ? (JSON.parse(text) as Record<string, unknown>) : null;
  } catch {
    json = null;
  }
  return { status: res.status, json };
}

beforeAll(async () => {
  const app = express();
  app.use(express.json());
  // Stands in for passport: a test header decides who is signed in.
  app.use((req, _res, next) => {
    const who = String(req.headers["x-test-user"] ?? "none") as Who;
    const signedIn = who !== "none";
    Object.assign(req, { isAuthenticated: () => signedIn, user: signedIn ? { authType: "password", userId: USERS[who as Exclude<Who, "none">].id } : undefined });
    next();
  });
  registerAuthRoutes(app);
  app.use("/api/v2", v2Routes);
  await new Promise<void>((resolve) => {
    server = app.listen(0, "127.0.0.1", resolve);
  });
  origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

afterAll(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()));
});

beforeEach(() => {
  vi.clearAllMocks();
  mocks.getUser.mockImplementation(async (id: string) => Object.values(USERS).find((u) => u.id === id) ?? null);
  mocks.list.mockResolvedValue({ items: [], total: 0, page: 1, pageSize: 24 });
  mocks.adminList.mockResolvedValue([]);
});

// A representative sweep of the staff mounts: org-scoped data, money, social, the catalogue, scrapers and the mapper.
const STAFF_MOUNTS: [string, string][] = [
  ["GET", "/api/v2/clients"],
  ["GET", "/api/v2/quotes"],
  ["GET", "/api/v2/bookings"],
  ["GET", "/api/v2/social-posts"],
  ["GET", "/api/v2/community-posts"],
  ["GET", "/api/v2/tour-operators"],
  ["GET", "/api/v2/scrapers"],
  ["POST", "/api/v2/json-mapper/map-to-ids"],
  ["POST", "/api/v2/scrapers/import-page"],
  ["POST", "/api/v2/quotes/images/presign"],
  ["GET", "/api/v2/airports"],
  ["GET", "/api/v2/platform-admin/users"],
  ["GET", "/api/v2/platform-admin/deal-finders"],
  ["GET", "/api/v2/users"],
  ["GET", "/api/v2/dashboard"],
  // Routes that look like "my own" endpoints but are agency data underneath.
  ["GET", "/api/v2/organizations/me"],
  ["GET", "/api/v2/invites"],
  ["GET", "/api/v2/customer-messaging/log"],
  ["GET", "/api/v2/onboarding/state"],
  ["GET", "/api/v2/realtime/stream"],
  ["GET", "/api/v2/activity-log"],
  ["GET", "/api/v2/user-org-roles/me"],
  ["POST", "/api/v2/user-org-roles/me/sell"],
];

describe("a deal finder session on the staff mounts", () => {
  it.each(STAFF_MOUNTS)("%s %s is refused with 403 and reaches no controller", async (method, url) => {
    const r = await call("deal-finder", method, url, method === "POST" ? {} : undefined);
    expect(r.status).toBe(403);
  });

  it("is also refused on the Super Admin deal finder endpoints", async () => {
    expect((await call("deal-finder", "POST", "/api/v2/platform-admin/deal-finders", { firstName: "A", lastName: "B", email: "a@x.test", password: "0123456789" })).status).toBe(403);
    expect(mocks.adminList).not.toHaveBeenCalled();
  });
});

describe("a deal finder's own account", () => {
  it("PATCH /api/auth/profile answers 200 with the deal finder context and no org", async () => {
    mocks.updateUser.mockResolvedValue({ ...USERS["deal-finder"], name: "Dana", firstName: "Dana", lastName: "Finder", email: "d@x.test", phoneNumber: "0123", emailVerified: true });
    const r = await call("deal-finder", "PATCH", "/api/auth/profile", { phoneNumber: "0123" });
    expect(r.status).toBe(200);
    expect(r.json).toMatchObject({ role: "deal_finder", orgRole: "deal_finder", orgRoles: ["deal_finder"], orgId: null, branchId: null, orgName: null, orgActive: null });
    expect(mocks.updateUser).toHaveBeenCalledWith("df-1", { phoneNumber: "0123" });
  });
});

describe("/deal-finder", () => {
  it("lets a deal finder in", async () => {
    const r = await call("deal-finder", "GET", "/api/v2/deal-finder/posts");
    expect(r.status).toBe(200);
    expect(r.json).toMatchObject({ success: true, data: { items: [], total: 0 } });
    expect(mocks.list).toHaveBeenCalledWith("df-1", expect.objectContaining({ owner: "all" }));
  });

  it("401 with no session", async () => {
    expect((await call("none", "GET", "/api/v2/deal-finder/posts")).status).toBe(401);
    expect(mocks.list).not.toHaveBeenCalled();
  });

  it("401 ACCOUNT_DEACTIVATED for a deactivated deal finder", async () => {
    const r = await call("banned-deal-finder", "GET", "/api/v2/deal-finder/posts");
    expect(r.status).toBe(401);
    expect(r.json).toMatchObject({ code: "ACCOUNT_DEACTIVATED" });
    expect(mocks.list).not.toHaveBeenCalled();
  });

  it("403 'Deal finder access only' for a staff user and for a platform admin", async () => {
    for (const who of ["staff", "platform-admin"] as const) {
      const r = await call(who, "GET", "/api/v2/deal-finder/posts");
      expect(r.status, who).toBe(403);
      expect(r.json).toMatchObject({ message: "Deal finder access only" });
    }
    expect(mocks.list).not.toHaveBeenCalled();
  });

  it("rejects an invalid body and a non-uuid id before the controller", async () => {
    expect((await call("deal-finder", "POST", "/api/v2/deal-finder/posts", { deal: {} })).status).toBe(400);
    expect((await call("deal-finder", "GET", "/api/v2/deal-finder/posts/not-a-uuid")).status).toBe(400);
  });
});

describe("Super Admin deal finder endpoints", () => {
  it("a platform admin reaches the list", async () => {
    const r = await call("platform-admin", "GET", "/api/v2/platform-admin/deal-finders");
    expect(r.status).toBe(200);
    expect(mocks.adminList).toHaveBeenCalledOnce();
  });

  it("a staff user is refused", async () => {
    expect((await call("staff", "GET", "/api/v2/platform-admin/deal-finders")).status).toBe(403);
    expect(mocks.adminList).not.toHaveBeenCalled();
  });
});
