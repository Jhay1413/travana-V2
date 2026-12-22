import type { Request, Response } from "express";
import { asyncHandler } from "../../utils/async-handler";
import { getScope } from "../../utils/scope";
import { successResponse } from "../../utils/response";
import { integrationTokenService } from "./integration-token.service";

export const integrationTokenController = {
  list: asyncHandler(async (req: Request, res: Response) => {
    const data = await integrationTokenService.list(getScope(req));
    res.setHeader("Cache-Control", "no-store");
    return successResponse(res, data, "Tokens retrieved successfully");
  }),

  create: asyncHandler(async (req: Request, res: Response) => {
    const { name } = req.body as { name: string };
    const data = await integrationTokenService.create(getScope(req), name);
    // The full token is in this reply only: never cache it.
    res.setHeader("Cache-Control", "no-store");
    return successResponse(res, data, "Token created. Copy it now: it will not be shown again.", 201);
  }),

  revoke: asyncHandler(async (req: Request, res: Response) => {
    const data = await integrationTokenService.revoke(getScope(req), String(req.params.id));
    return successResponse(res, data, "Token revoked");
  }),
};
