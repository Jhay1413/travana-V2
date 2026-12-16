import type { Request, Response } from "express";
import { asyncHandler } from "../../utils/async-handler";
import { successResponse } from "../../utils/response";
import { getRequestActor } from "../../utils/request-actor";
import { dealFinderAdminService } from "./deal-finder-admin.service";
import { parseCreateDealFinderBody, parseDeactivateReason } from "./deal-finder-admin.validator";

export const dealFinderAdminController = {
  list: asyncHandler(async (_req: Request, res: Response) => {
    return successResponse(res, await dealFinderAdminService.list(), "Deal finders retrieved successfully");
  }),

  create: asyncHandler(async (req: Request, res: Response) => {
    const created = await dealFinderAdminService.create(getRequestActor(req), parseCreateDealFinderBody(req.body));
    return successResponse(res, created, "Deal finder created", 201);
  }),

  deactivate: asyncHandler(async (req: Request, res: Response) => {
    const { id } = req.params as { id: string };
    const reason = parseDeactivateReason(req.body);
    return successResponse(res, await dealFinderAdminService.deactivate(getRequestActor(req), id, reason), "Deal finder deactivated");
  }),

  reactivate: asyncHandler(async (req: Request, res: Response) => {
    const { id } = req.params as { id: string };
    return successResponse(res, await dealFinderAdminService.reactivate(getRequestActor(req), id), "Deal finder reactivated");
  }),

  setPassword: asyncHandler(async (req: Request, res: Response) => {
    const { id } = req.params as { id: string };
    const { password } = req.body as { password: string };
    return successResponse(res, await dealFinderAdminService.setPassword(getRequestActor(req), id, password), "Password updated");
  }),
};
