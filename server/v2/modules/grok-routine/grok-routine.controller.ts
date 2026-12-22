import type { Request, Response } from "express";
import { asyncHandler } from "../../utils/async-handler";
import { getScope } from "../../utils/scope";
import { successResponse } from "../../utils/response";
import { grokRoutineService } from "./grok-routine.service";

export const grokRoutineController = {
  get: asyncHandler(async (req: Request, res: Response) => {
    const data = await grokRoutineService.getConfig(getScope(req));
    res.setHeader("Cache-Control", "no-store");
    return successResponse(res, data, "Grok routine retrieved successfully");
  }),

  save: asyncHandler(async (req: Request, res: Response) => {
    const body = req.body as { webhook_url?: string | null; secret?: string; enabled: boolean };
    // Omitted keeps the saved address; null or blank clears it.
    const url = body.webhook_url === undefined ? undefined : (body.webhook_url?.trim() || null);
    const data = await grokRoutineService.saveConfig(getScope(req), { webhookUrl: url, secret: body.secret, enabled: body.enabled });
    res.setHeader("Cache-Control", "no-store");
    return successResponse(res, data, "Grok routine saved");
  }),

  test: asyncHandler(async (req: Request, res: Response) => {
    const data = await grokRoutineService.sendTest(getScope(req));
    res.setHeader("Cache-Control", "no-store");
    return successResponse(res, data, data.ok ? "Test sent" : "Test could not be delivered");
  }),
};
