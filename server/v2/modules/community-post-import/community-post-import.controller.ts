import type { Request, Response } from "express";
import { asyncHandler } from "../../utils/async-handler";
import { getRequestActor } from "../../utils/request-actor";
import { successResponse } from "../../utils/response";
import { communityPostImportService } from "./community-post-import.service";
import { extractDeals } from "./community-post-import.validator";

export const communityPostImportController = {
  /** Super Admin: the body is the parsed JSON file (one deal, an array, or { deals: [...] }). */
  import: asyncHandler(async (req: Request, res: Response) => {
    const result = await communityPostImportService.importDeals(extractDeals(req.body), getRequestActor(req).userId);
    return successResponse(res, result, "Community posts imported");
  }),
};
