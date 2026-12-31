import type { AddressInfo } from "node:net";
import type { Server } from "node:http";
import express from "express";
import type { NextFunction, Request, Response } from "express";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

// The REAL router, guards, validate(), controller and error handler; scope faked from headers, service mocked.
vi.mock("../../config/database", () => ({ db: {}, afterCommit: (fn: () => void) => fn() }));
vi.mock("../../middlewares/auth", () => ({
  isAuthenticated: (_req: Request, _res: Response, next: NextFunction) => next(),
}));
vi.mock("../../middlewares/org-branch-scope", () => ({
  orgBranchScope: (req: Request, _res: Response, next: NextFunction) => {
    const h = req.headers;
    req.orgId = typeof h["x-org"] === "string" ? h["x-org"] : "o1";
    req.orgRole = String(h["x-role"] ?? "");
    next();
  },
}));
vi.mock("./agency-profile.service", () => ({
  agencyProfileService: { get: vi.fn(), update: vi.fn(), uploadImage: vi.fn(), deleteStagedImage: vi.fn() },
}));

import { errorHandler } from "../../middlewares/error.middleware";
import { agencyProfileService } from "./agency-profile.service";
import router from "./agency-profile.routes";

let server: Server;
let url: string;

beforeAll(() => {
  const app = express();
  app.use(express.json());
  app.use("/api/v2/agency-profile", router);
  app.use(errorHandler);
  server = app.listen(0);
  url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/v2/agency-profile`;
});

afterAll(() => {
  server.close();
});

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(agencyProfileService.get).mockResolvedValue({ name: "Acme" } as never);
  vi.mocked(agencyProfileService.update).mockResolvedValue({ name: "Acme 2" } as never);
});

const call = (method: string, role: string, body?: unknown, headers: Record<string, string> = {}) =>
  fetch(url, {
    method,
    headers: { "x-role": role, "content-type": "application/json", ...headers },
    body: body === undefined ? undefined : JSON.stringify(body),
  });

describe("/api/v2/agency-profile", () => {
  it("403s agents, branch managers and others on GET and PATCH", async () => {
    for (const role of ["agent", "branch_manager", "homeworker", "referral_agent", "social_media_manager"]) {
      expect((await call("GET", role)).status, role).toBe(403);
      expect((await call("PATCH", role, { name: "X" })).status, role).toBe(403);
    }
    expect(agencyProfileService.get).not.toHaveBeenCalled();
    expect(agencyProfileService.update).not.toHaveBeenCalled();
  });

  it("403s a platform admin who is not impersonating an agency", async () => {
    expect((await call("GET", "platform_admin", undefined, { "x-org": "" })).status).toBe(403);
  });

  it("returns the profile to an agency admin in the standard envelope", async () => {
    const res = await call("GET", "org_admin");
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ success: true, data: { name: "Acme" } });
    expect(agencyProfileService.get).toHaveBeenCalledWith("o1");
  });

  it("400s a bad body before the controller", async () => {
    for (const body of [{ plan: "growth" }, { slug: "No Spaces" }, { settings: { billing: {} } }]) {
      expect((await call("PATCH", "org_admin", body)).status, JSON.stringify(body)).toBe(400);
    }
    expect(agencyProfileService.update).not.toHaveBeenCalled();
  });

  it("passes a valid body to the service for the caller's own agency", async () => {
    const res = await call("PATCH", "org_admin", { name: "Acme 2" });
    expect(res.status).toBe(200);
    expect(agencyProfileService.update).toHaveBeenCalledWith("o1", { name: "Acme 2" });
  });
});

describe("/api/v2/agency-profile/images", () => {
  const upload = (slot: string, role: string, size = 10, field = "file", headers: Record<string, string> = {}) => {
    const form = new FormData();
    form.append(field, new Blob([new Uint8Array(size)]), "logo.png");
    return fetch(`${url}/images/${slot}`, { method: "POST", headers: { "x-role": role, ...headers }, body: form });
  };
  const discard = (query: string, role: string) =>
    fetch(`${url}/images/staged${query}`, { method: "DELETE", headers: { "x-role": role } });

  beforeEach(() => {
    vi.mocked(agencyProfileService.uploadImage).mockResolvedValue({ url: "/u", width: 1, height: 2, warnings: [] });
    vi.mocked(agencyProfileService.deleteStagedImage).mockResolvedValue(undefined);
  });

  it("403s other roles and a platform admin outside impersonation", async () => {
    for (const role of ["agent", "branch_manager", "homeworker"]) {
      expect((await upload("logo", role)).status, role).toBe(403);
      expect((await discard("?url=/u", role)).status, role).toBe(403);
    }
    expect((await upload("logo", "platform_admin", 10, "file", { "x-org": "" })).status).toBe(403);
    expect(agencyProfileService.uploadImage).not.toHaveBeenCalled();
    expect(agencyProfileService.deleteStagedImage).not.toHaveBeenCalled();
  });

  it("201s with the standard envelope and passes the file for the caller's agency", async () => {
    const res = await upload("logoDark", "org_admin");
    expect(res.status).toBe(201);
    expect(await res.json()).toMatchObject({ success: true, data: { url: "/u", width: 1, height: 2, warnings: [] } });
    expect(agencyProfileService.uploadImage).toHaveBeenCalledWith("o1", "logoDark", expect.objectContaining({ size: 10 }));
  });

  it("400s a bad slot or a wrong field name", async () => {
    expect((await upload("avatar", "org_admin")).status).toBe(400);
    expect((await upload("logo", "org_admin", 10, "image")).status).toBe(400);
    expect(agencyProfileService.uploadImage).not.toHaveBeenCalled();
  });

  it("accepts exactly 5 MB and 413s anything larger", async () => {
    expect((await upload("logo", "org_admin", 5 * 1024 * 1024)).status).toBe(201);
    const res = await upload("logo", "org_admin", 5 * 1024 * 1024 + 1);
    expect(res.status).toBe(413);
    expect(await res.json()).toMatchObject({ message: "That file is over 5 MB. Try a smaller one." });
    expect(agencyProfileService.uploadImage).toHaveBeenCalledTimes(1);
  });

  it("204s a discard and 400s one without a url", async () => {
    const staged = "/api/v2/files/img?key=org-branding%2Fo1%2Fa.png";
    expect((await discard(`?url=${encodeURIComponent(staged)}`, "org_admin")).status).toBe(204);
    expect(agencyProfileService.deleteStagedImage).toHaveBeenCalledWith("o1", staged);
    expect((await discard("", "org_admin")).status).toBe(400);
  });
});
