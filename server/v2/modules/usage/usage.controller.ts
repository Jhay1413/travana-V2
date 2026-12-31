import { Request, Response } from "express";
import { asyncHandler } from "../../utils/async-handler";
import { successResponse } from "../../utils/response";
import { getScope } from "../../utils/scope";
import { usageService } from "./usage.service";
import { usageReportService } from "./usage-report.service";
import type { AlertSettingsBody } from "@shared/usage/usage.contract";

export const usageController = {
  // GET /api/v2/usage/summary — current-period AI + SendSeven usage vs limits.
  getSummary: asyncHandler(async (req: Request, res: Response) => {
    const { orgId } = getScope(req);
    const data = await usageService.getOrgUsageSummary(orgId);
    return successResponse(res, data, "Usage summary retrieved");
  }),

  // GET /api/v2/usage/history?months=6
  getHistory: asyncHandler(async (req: Request, res: Response) => {
    const { orgId } = getScope(req);
    const months = Number((req.query.months as string | undefined) ?? 6);
    const data = await usageService.getOrgUsageHistory(orgId, months);
    return successResponse(res, data, "Usage history retrieved");
  }),

  // GET /api/v2/usage/month?month=YYYY-MM
  getMonth: asyncHandler(async (req: Request, res: Response) => {
    const { orgId } = getScope(req);
    const data = await usageReportService.getMonth(orgId, req.query.month as string | undefined);
    return successResponse(res, data, "Monthly usage retrieved");
  }),

  // GET /api/v2/usage/months?months=6
  getMonths: asyncHandler(async (req: Request, res: Response) => {
    const { orgId } = getScope(req);
    const months = Number((req.query.months as string | undefined) ?? 6);
    const data = await usageReportService.getMonths(orgId, months);
    return successResponse(res, data, "Usage history retrieved");
  }),

  // GET /api/v2/usage/plan-fit
  getPlanFit: asyncHandler(async (req: Request, res: Response) => {
    const { orgId } = getScope(req);
    const data = await usageReportService.getPlanFit(orgId);
    return successResponse(res, data, "Plan fit retrieved");
  }),

  // GET /api/v2/usage/alert-settings
  getAlertSettings: asyncHandler(async (req: Request, res: Response) => {
    const { orgId, impersonating } = getScope(req);
    const data = await usageReportService.getAlertSettings(orgId, impersonating === true);
    return successResponse(res, data, "Alert settings retrieved");
  }),

  // PUT /api/v2/usage/alert-settings
  saveAlertSettings: asyncHandler(async (req: Request, res: Response) => {
    const { orgId, userId } = getScope(req);
    const data = await usageReportService.saveAlertSettings(orgId, req.body as AlertSettingsBody, userId);
    return successResponse(res, data, "Alert settings saved");
  }),
};
