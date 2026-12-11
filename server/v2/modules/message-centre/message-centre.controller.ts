import type { Request, Response } from "express";
import { asyncHandler } from "../../utils/async-handler";
import { AppError } from "../../utils/error-handler";
import { getUserId } from "../../utils/get-user-id";
import { successResponse } from "../../utils/response";
import { getScope } from "../../utils/scope";
import { messageCentreService } from "./message-centre.service";

export const messageCentreController = {
  // GET /api/v2/message-centre/overview
  overview: asyncHandler(async (req: Request, res: Response) => {
    const orgId = getScope(req).orgId;
    if (!orgId) throw new AppError("No organisation in scope", 400);
    return successResponse(res, await messageCentreService.overview(orgId, getUserId(req)), "Overview retrieved");
  }),
};
