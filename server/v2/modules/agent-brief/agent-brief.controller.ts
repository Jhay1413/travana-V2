import type { Request, Response } from "express";
import { asyncHandler } from "../../utils/async-handler";
import { getScope } from "../../utils/scope";
import { successResponse } from "../../utils/response";
import { agentBriefService } from "./agent-brief.service";
import type { SaveNoteBody } from "./agent-brief.validator";

export const agentBriefController = {
  getBrief: asyncHandler(async (req: Request, res: Response) => {
    // validate() does not write parsed values back, so the default is applied here.
    const day = req.query.day === "yesterday" ? "yesterday" : "today";
    const data = await agentBriefService.getBrief(getScope(req), String(req.params.userId), day);
    // Manager notes ride along: never cached.
    res.setHeader("Cache-Control", "no-store");
    return successResponse(res, data, "Agent brief retrieved successfully");
  }),

  getNote: asyncHandler(async (req: Request, res: Response) => {
    const data = await agentBriefService.getNote(getScope(req), String(req.params.userId));
    res.setHeader("Cache-Control", "no-store");
    return successResponse(res, data, "Agent brief note retrieved successfully");
  }),

  saveNote: asyncHandler(async (req: Request, res: Response) => {
    const body = req.body as SaveNoteBody;
    const data = await agentBriefService.saveNote(getScope(req), String(req.params.userId), body.body);
    return successResponse(res, data, "Agent brief note saved");
  }),
};
