import type { Request, Response } from "express";
import { forwardsService, DEFAULT_UPCOMING_DAYS } from "./forwards.service";
import { successResponse } from "../../utils/response";
import { asyncHandler } from "../../utils/async-handler";
import { getScope } from "../../utils/scope";

export const forwardsController = {
  getOverview: asyncHandler(async (req: Request, res: Response) => {
    const data = await forwardsService.getOverview(getScope(req));
    return successResponse(res, data, "Forwards overview retrieved successfully");
  }),

  getUpcoming: asyncHandler(async (req: Request, res: Response) => {
    // validate() does not write parsed values back, so convert here.
    const raw = req.query.days;
    const days = raw === undefined ? DEFAULT_UPCOMING_DAYS : Number(raw);
    const data = await forwardsService.getUpcoming(getScope(req), days);
    return successResponse(res, data, "Upcoming forwards retrieved successfully");
  }),

  getMonthBookings: asyncHandler(async (req: Request, res: Response) => {
    const month = req.params.month as string;
    const data = await forwardsService.getMonthBookings(getScope(req), month);
    return successResponse(res, data, "Month forwards retrieved successfully");
  }),

  exportCsv: asyncHandler(async (req: Request, res: Response) => {
    const { csv, filename } = await forwardsService.exportCsv(getScope(req));
    res.setHeader("Content-Type", "text/csv; charset=utf-8");
    res.setHeader("Cache-Control", "no-store");
    res.setHeader("Content-Disposition", `attachment; filename="${filename}"`);
    res.status(200).send(csv);
  }),
};
