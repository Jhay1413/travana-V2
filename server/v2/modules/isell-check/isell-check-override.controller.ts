import type { Request, Response } from "express";
import { asyncHandler } from "../../utils/async-handler";
import { getScope } from "../../utils/scope";
import { successResponse } from "../../utils/response";
import { isellCheckOverrideService } from "./isell-check-override.service";

export const isellCheckOverrideController = {
  /** Staff: "Update from iSell" for one booking. */
  apply: asyncHandler(async (req: Request, res: Response) => {
    const { checkId } = req.body as { checkId: string };
    const data = await isellCheckOverrideService.apply(getScope(req), String(req.params.bookingId), checkId);
    res.setHeader("Cache-Control", "no-store");
    return successResponse(res, data, "Booking updated from iSell");
  }),
};
