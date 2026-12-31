import { describe, it, expect, vi, beforeEach } from "vitest";
import express from "express";
import type { AddressInfo } from "node:net";

vi.mock("./usage.service", () => ({ usageService: { getOrgUsageSummary: vi.fn(), getOrgUsageHistory: vi.fn() } }));
vi.mock("./usage-report.service", () => ({
  usageReportService: { getMonth: vi.fn(), getMonths: vi.fn(), getPlanFit: vi.fn(), getAlertSettings: vi.fn(), saveAlertSettings: vi.fn() },
}));

import router from "./usage.routes";
import { usageService } from "./usage.service";
import { usageReportService as report } from "./usage-report.service";
import { AppError } from "../../utils/error-handler";

const mock = (fn: unknown) => vi.mocked(fn as (...args: unknown[]) => unknown);

interface Caller {
  orgRole?: string;
  orgId?: string;
  impersonating?: boolean;
}

async function call(method: "GET" | "PUT", path: string, caller: Caller = { orgRole: "org_admin", orgId: "org-1" }, body?: unknown) {
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    Object.assign(req, { orgId: caller.orgId ?? "", orgRole: caller.orgRole, impersonating: caller.impersonating, user: { authType: "password", userId: "u1" } });
    next();
  });
  app.use(router);
  app.use((err: { statusCode?: number; message: string }, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
    res.status(err.statusCode ?? 500).json({ message: err.message });
  });
  const server = app.listen(0);
  try {
    const res = await fetch(`http://127.0.0.1:${(server.address() as AddressInfo).port}${path}`, {
      method,
      headers: body ? { "content-type": "application/json" } : undefined,
      body: body ? JSON.stringify(body) : undefined,
    });
    return { status: res.status, body: (await res.json()) as { data?: unknown; message?: string } };
  } finally {
    server.close();
  }
}

const READS = ["/summary", "/history", "/month", "/months", "/plan-fit", "/alert-settings"];

beforeEach(() => vi.resetAllMocks());

describe("usage routes: owner only", () => {
  it.each(["agent", "branch_manager", "homeworker", "social_media_manager", "platform_admin", undefined])("403 for %s on every endpoint", async (orgRole) => {
    for (const path of READS) expect((await call("GET", path, { orgRole, orgId: "org-1" })).status, path).toBe(403);
    expect((await call("PUT", "/alert-settings", { orgRole, orgId: "org-1" }, { emailAt80: true, emailWhenOver: true })).status).toBe(403);
    expect(usageService.getOrgUsageSummary).not.toHaveBeenCalled();
    expect(report.saveAlertSettings).not.toHaveBeenCalled();
  });

  it("403 for a caller with no org", async () => {
    for (const path of READS) expect((await call("GET", path, {})).status, path).toBe(403);
  });

  it("200 for an org_admin on every endpoint, /summary and /history included", async () => {
    for (const path of READS) expect((await call("GET", path)).status, path).toBe(200);
    expect(usageService.getOrgUsageSummary).toHaveBeenCalledWith("org-1");
    expect(usageService.getOrgUsageHistory).toHaveBeenCalledWith("org-1", 6);
  });
});

describe("usage controller", () => {
  it("passes the month and month count to the service and wraps the answer", async () => {
    mock(report.getMonth).mockResolvedValue({ month: "2026-11" });
    const res = await call("GET", "/month?month=2026-11");
    expect(res.body).toMatchObject({ success: true, data: { month: "2026-11" } });
    expect(report.getMonth).toHaveBeenCalledWith("org-1", "2026-11");

    await call("GET", "/month");
    expect(report.getMonth).toHaveBeenLastCalledWith("org-1", undefined);
    await call("GET", "/months");
    expect(report.getMonths).toHaveBeenLastCalledWith("org-1", 6);
    await call("GET", "/months?months=12");
    expect(report.getMonths).toHaveBeenLastCalledWith("org-1", 12);
  });

  it.each(["/month?month=2026-13", "/month?month=nov", "/month?month=2026-11&month=2026-10", "/months?months=0", "/months?months=13", "/months?months=x"])(
    "400 for %s",
    async (path) => {
      expect((await call("GET", path)).status).toBe(400);
      expect(report.getMonth).not.toHaveBeenCalled();
      expect(report.getMonths).not.toHaveBeenCalled();
    },
  );

  it("returns the service's 400 for a month out of range", async () => {
    mock(report.getMonth).mockRejectedValue(new AppError("Month out of range", 400));
    expect(await call("GET", "/month?month=2020-01")).toMatchObject({ status: 400, body: { message: "Month out of range" } });
  });

  it("saves alert settings with the caller's id", async () => {
    const settings = { emailAt80: false, emailWhenOver: true };
    expect((await call("PUT", "/alert-settings", undefined, settings)).status).toBe(200);
    expect(report.saveAlertSettings).toHaveBeenCalledWith("org-1", settings, "u1");
  });

  it("lets a Super Admin signed in as the agency read the switches but not change them", async () => {
    const caller = { orgRole: "org_admin", orgId: "org-1", impersonating: true };
    expect((await call("GET", "/alert-settings", caller)).status).toBe(200);
    expect(report.getAlertSettings).toHaveBeenLastCalledWith("org-1", true);
    await call("GET", "/alert-settings");
    expect(report.getAlertSettings).toHaveBeenLastCalledWith("org-1", false);
    expect((await call("PUT", "/alert-settings", caller, { emailAt80: false, emailWhenOver: false })).status).toBe(403);
    expect(report.saveAlertSettings).not.toHaveBeenCalled();
  });

  it.each([{ emailAt80: true }, { emailAt80: "yes", emailWhenOver: true }, { emailAt80: true, emailWhenOver: true, orgId: "org-2" }])(
    "400 for the body %j",
    async (body) => {
      expect((await call("PUT", "/alert-settings", undefined, body)).status).toBe(400);
      expect(report.saveAlertSettings).not.toHaveBeenCalled();
    },
  );
});
