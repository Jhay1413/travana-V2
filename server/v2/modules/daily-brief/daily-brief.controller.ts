import type { Request, Response } from "express";
import { asyncHandler } from "../../utils/async-handler";
import { getScope } from "../../utils/scope";
import { successResponse } from "../../utils/response";
import { dailyBriefService } from "./daily-brief.service";
import type { GetBriefQuery, TickPointBody } from "./daily-brief.validator";

export const dailyBriefController = {
  getBrief: asyncHandler(async (req: Request, res: Response) => {
    // validate() does not write parsed values back, so the defaults are applied here.
    const day: GetBriefQuery["day"] = req.query.day === "yesterday" ? "yesterday" : "today";
    const scope = typeof req.query.scope === "string" ? req.query.scope : "agency";
    const data = await dailyBriefService.getBrief(getScope(req), day, scope);
    res.setHeader("Cache-Control", "no-store");
    return successResponse(res, data, "Daily brief retrieved successfully");
  }),

  tickPoint: asyncHandler(async (req: Request, res: Response) => {
    const body = req.body as TickPointBody;
    const data = await dailyBriefService.setMeetingTick(getScope(req), String(req.params.pointKey), body.date, body.ticked);
    return successResponse(res, data, "Meeting point saved");
  }),
};
