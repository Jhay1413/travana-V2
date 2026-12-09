import { Request, Response } from "express";
import { organizationOverviewTeamService } from "./organization-overview-team.service";
import { successResponse } from "../../utils/response";
import { asyncHandler } from "../../utils/async-handler";
import { getScope } from "../../utils/scope";
import type { OverviewBranchQuery } from "./organization-overview.validator";
import type { ProfitTrendQuery, TeamActivityQuery } from "./organization-overview-team.validator";

export const organizationOverviewTeamController = {
  getHeadline: asyncHandler(async (req: Request, res: Response) => {
    const { branchId } = req.query as unknown as OverviewBranchQuery;
    const data = await organizationOverviewTeamService.getHeadline(getScope(req), branchId);
    return successResponse(res, data, "Headline comparisons retrieved successfully");
  }),

  getTeamSales: asyncHandler(async (req: Request, res: Response) => {
    const { branchId } = req.query as unknown as OverviewBranchQuery;
    const data = await organizationOverviewTeamService.getTeamSales(getScope(req), branchId);
    return successResponse(res, data, "Team sales retrieved successfully");
  }),

  exportTeamSales: asyncHandler(async (req: Request, res: Response) => {
    const { branchId } = req.query as unknown as OverviewBranchQuery;
    const { csv, filename } = await organizationOverviewTeamService.exportTeamSalesCsv(getScope(req), branchId);
    res.setHeader("Content-Type", "text/csv; charset=utf-8");
    res.setHeader("Cache-Control", "no-store");
    res.setHeader("Content-Disposition", `attachment; filename="${filename}"`);
    res.status(200).send(csv);
  }),

  getProfitTrend: asyncHandler(async (req: Request, res: Response) => {
    // validate() does not write parsed values back, so convert here.
    const { branchId, months } = req.query as unknown as ProfitTrendQuery;
    const data = await organizationOverviewTeamService.getProfitTrend(
      getScope(req),
      months === undefined ? undefined : Number(months),
      branchId,
    );
    return successResponse(res, data, "Profit trend retrieved successfully");
  }),

  getTeamActivity: asyncHandler(async (req: Request, res: Response) => {
    const { branchId, period } = req.query as unknown as TeamActivityQuery;
    const data = await organizationOverviewTeamService.getTeamActivity(getScope(req), period, branchId);
    return successResponse(res, data, "Team activity retrieved successfully");
  }),
};
