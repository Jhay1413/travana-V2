import type { Request, Response } from "express";
import { asyncHandler } from "../../utils/async-handler";
import { successResponse } from "../../utils/response";
import { getScope } from "../../utils/scope";
import { activityLogService } from "./activity-log.service";
import { parseListQuery } from "./activity-log.validator";

export const activityLogController = {
  list: asyncHandler(async (req: Request, res: Response) => {
    const data = await activityLogService.list(getScope(req), parseListQuery(req.query));
    return successResponse(res, data, "Activity log retrieved successfully");
  }),

  options: asyncHandler(async (req: Request, res: Response) => {
    const orgId = typeof req.query.orgId === "string" ? req.query.orgId : undefined;
    const data = await activityLogService.options(getScope(req), orgId);
    return successResponse(res, data, "Activity log options retrieved successfully");
  }),
};
