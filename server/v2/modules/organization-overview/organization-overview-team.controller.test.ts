import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("./organization-overview-team.service", () => ({
  organizationOverviewTeamService: {
    getHeadline: vi.fn(),
    getTeamSales: vi.fn(),
    exportTeamSalesCsv: vi.fn(),
    getProfitTrend: vi.fn(),
    getTeamActivity: vi.fn(),
  },
}));

import { organizationOverviewTeamController as controller } from "./organization-overview-team.controller";
import { organizationOverviewTeamService as service } from "./organization-overview-team.service";
import { AppError } from "../../utils/error-handler";

function req(query: Record<string, unknown>) {
  return {
    query, params: {}, body: {}, orgId: "o1", branchId: null, orgRole: "org_admin", orgRoles: ["org_admin"],
    user: { authType: "password", userId: "u1" },
  } as never;
}

function mockRes() {
  const res: Record<string, ReturnType<typeof vi.fn>> = {};
  res.status = vi.fn().mockReturnValue(res);
  res.json = vi.fn().mockReturnValue(res);
  res.send = vi.fn().mockReturnValue(res);
  res.setHeader = vi.fn().mockReturnValue(res);
  return res;
}

const scopeMatcher = expect.objectContaining({ orgId: "o1" });
const flush = () => new Promise((r) => setImmediate(r));

beforeEach(() => vi.clearAllMocks());

describe("organizationOverviewTeamController", () => {
  it("getHeadline returns 200 in the success envelope and forwards the branch", async () => {
    const data = { workingDaysLeft: 3 };
    vi.mocked(service.getHeadline).mockResolvedValue(data as never);
    const res = mockRes();
    await controller.getHeadline(req({ branchId: "b1" }), res as never, vi.fn());
    expect(service.getHeadline).toHaveBeenCalledWith(scopeMatcher, "b1");
    expect(res.status).toHaveBeenCalledWith(200);
    expect(res.json.mock.calls[0][0]).toMatchObject({ success: true, data });
  });

  it("getTeamSales returns 200", async () => {
    vi.mocked(service.getTeamSales).mockResolvedValue({ rows: [] } as never);
    const res = mockRes();
    await controller.getTeamSales(req({}), res as never, vi.fn());
    expect(service.getTeamSales).toHaveBeenCalledWith(scopeMatcher, undefined);
    expect(res.status).toHaveBeenCalledWith(200);
  });

  it("getProfitTrend converts months to a number, or leaves it undefined", async () => {
    vi.mocked(service.getProfitTrend).mockResolvedValue({ months: 6, rows: [] });
    await controller.getProfitTrend(req({ months: "12", branchId: "b1" }), mockRes() as never, vi.fn());
    expect(service.getProfitTrend).toHaveBeenLastCalledWith(scopeMatcher, 12, "b1");
    await controller.getProfitTrend(req({}), mockRes() as never, vi.fn());
    expect(service.getProfitTrend).toHaveBeenLastCalledWith(scopeMatcher, undefined, undefined);
  });

  it("getTeamActivity forwards period and branch", async () => {
    vi.mocked(service.getTeamActivity).mockResolvedValue({ rows: [] } as never);
    const res = mockRes();
    await controller.getTeamActivity(req({ period: "week", branchId: "b1" }), res as never, vi.fn());
    expect(service.getTeamActivity).toHaveBeenCalledWith(scopeMatcher, "week", "b1");
    expect(res.status).toHaveBeenCalledWith(200);
  });

  it("exportTeamSales sends the CSV with text/csv and an attachment filename", async () => {
    vi.mocked(service.exportTeamSalesCsv).mockResolvedValue({ csv: "﻿Name\r\n", filename: "team-sales-2026-12-08.csv" });
    const res = mockRes();
    await controller.exportTeamSales(req({}), res as never, vi.fn());
    expect(res.setHeader).toHaveBeenCalledWith("Content-Type", "text/csv; charset=utf-8");
    expect(res.setHeader).toHaveBeenCalledWith("Cache-Control", "no-store");
    expect(res.setHeader).toHaveBeenCalledWith("Content-Disposition", 'attachment; filename="team-sales-2026-12-08.csv"');
    expect(res.status).toHaveBeenCalledWith(200);
    expect(res.send).toHaveBeenCalledWith("﻿Name\r\n");
    expect(res.json).not.toHaveBeenCalled();
  });

  it("exportTeamSales uses the service's branch-aware filename and forwards the branch", async () => {
    vi.mocked(service.exportTeamSalesCsv).mockResolvedValue({ csv: "x", filename: "team-sales-leeds-2026-12-08.csv" });
    const res = mockRes();
    await controller.exportTeamSales(req({ branchId: "b1" }), res as never, vi.fn());
    expect(service.exportTeamSalesCsv).toHaveBeenCalledWith(scopeMatcher, "b1");
    expect(res.setHeader).toHaveBeenCalledWith("Content-Disposition", 'attachment; filename="team-sales-leeds-2026-12-08.csv"');
    expect(res.setHeader).toHaveBeenCalledWith("Cache-Control", "no-store");
  });

  it.each(["getHeadline", "getTeamSales", "exportTeamSales", "getProfitTrend", "getTeamActivity"] as const)(
    "%s hands the service's 403 (no org context) to next and sends nothing",
    async (name) => {
      const err = new AppError("Select an organisation first", 403);
      vi.mocked(service.getHeadline).mockRejectedValue(err);
      vi.mocked(service.getTeamSales).mockRejectedValue(err);
      vi.mocked(service.exportTeamSalesCsv).mockRejectedValue(err);
      vi.mocked(service.getProfitTrend).mockRejectedValue(err);
      vi.mocked(service.getTeamActivity).mockRejectedValue(err);
      const res = mockRes();
      const next = vi.fn();
      await controller[name](req({ period: "today" }), res as never, next);
      await flush();
      expect(next).toHaveBeenCalledWith(err);
      expect((next.mock.calls[0][0] as AppError).statusCode).toBe(403);
      expect(res.json).not.toHaveBeenCalled();
      expect(res.send).not.toHaveBeenCalled();
    },
  );
});
