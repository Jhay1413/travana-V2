import type { Request, Response } from "express";
import type { AgencyImageSlot } from "@shared/agency-profile/agency-profile.contract";
import { asyncHandler } from "../../utils/async-handler";
import { AppError } from "../../utils/error-handler";
import { successResponse } from "../../utils/response";
import { agencyProfileService } from "./agency-profile.service";

/** A platform admin outside impersonation has no agency. */
function requireOrgId(req: Request): string {
  if (!req.orgId) throw new AppError("No organisation context", 403);
  return req.orgId;
}

export const agencyProfileController = {
  get: asyncHandler(async (req: Request, res: Response) => {
    successResponse(res, await agencyProfileService.get(requireOrgId(req)));
  }),

  update: asyncHandler(async (req: Request, res: Response) => {
    const data = await agencyProfileService.update(requireOrgId(req), req.body);
    successResponse(res, data, "Business profile saved");
  }),

  uploadImage: asyncHandler(async (req: Request, res: Response) => {
    // The slot was checked by validate() on the route.
    const data = await agencyProfileService.uploadImage(requireOrgId(req), req.params.slot as AgencyImageSlot, req.file);
    successResponse(res, data, "Image uploaded", 201);
  }),

  deleteStagedImage: asyncHandler(async (req: Request, res: Response) => {
    await agencyProfileService.deleteStagedImage(requireOrgId(req), String(req.query.url));
    res.status(204).end();
  }),
};
