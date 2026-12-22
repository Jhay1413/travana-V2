import type { Request, Response } from "express";
import { asyncHandler } from "../../utils/async-handler";
import { getRequestActor } from "../../utils/request-actor";
import { successResponse } from "../../utils/response";
import { grokRoutinePlatformService } from "../grok-routine/grok-routine-platform.service";
import { integrationTokenService } from "../integration-token/integration-token.service";

// Super Admin: the platform Grok Bot page (token, routine). Replies describe secrets (a masked address, a one-time token):
// the routes keep them out of the request log, and nothing here is ever cached.
export const isellPlatformController = {
  listTokens: asyncHandler(async (_req: Request, res: Response) => {
    res.setHeader("Cache-Control", "no-store");
    return successResponse(res, await integrationTokenService.listPlatform(), "Platform tokens retrieved successfully");
  }),

  createToken: asyncHandler(async (req: Request, res: Response) => {
    const { name } = req.body as { name: string };
    res.setHeader("Cache-Control", "no-store");
    return successResponse(res, await integrationTokenService.createPlatform(getRequestActor(req), name), "Token created. Copy it now: it is not shown again.", 201);
  }),

  revokeToken: asyncHandler(async (req: Request, res: Response) => {
    res.setHeader("Cache-Control", "no-store");
    return successResponse(res, await integrationTokenService.revokePlatform(getRequestActor(req), String(req.params.id)), "Token revoked");
  }),

  getRoutine: asyncHandler(async (_req: Request, res: Response) => {
    res.setHeader("Cache-Control", "no-store");
    return successResponse(res, await grokRoutinePlatformService.getConfig(), "Platform routine retrieved successfully");
  }),

  saveRoutine: asyncHandler(async (req: Request, res: Response) => {
    const body = req.body as { webhook_url?: string | null; secret?: string; enabled: boolean };
    // Omitted keeps the saved address; null or blank clears it.
    const url = body.webhook_url === undefined ? undefined : (body.webhook_url?.trim() || null);
    const data = await grokRoutinePlatformService.saveConfig({ webhookUrl: url, secret: body.secret, enabled: body.enabled }, getRequestActor(req));
    res.setHeader("Cache-Control", "no-store");
    return successResponse(res, data, "Platform routine saved");
  }),

  testRoutine: asyncHandler(async (req: Request, res: Response) => {
    const data = await grokRoutinePlatformService.sendTest(getRequestActor(req));
    res.setHeader("Cache-Control", "no-store");
    return successResponse(res, data, data.ok ? "Test sent" : "Test could not be delivered");
  }),
};
