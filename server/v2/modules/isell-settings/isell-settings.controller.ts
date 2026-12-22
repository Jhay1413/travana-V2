import type { Request, Response } from "express";
import type { IsellMode, IsellPauseReason } from "@shared/isell-check/isell-settings.contract";
import { asyncHandler } from "../../utils/async-handler";
import { getRequestActor } from "../../utils/request-actor";
import { getScope } from "../../utils/scope";
import { successResponse } from "../../utils/response";
import { isellSettingsService } from "./isell-settings.service";
import type { IsellSettingsUpdate } from "./isell-settings.types";

/** The :id of the route (a UUID, checked by the validator middleware before this runs). */
function orgIdOf(req: Request): string {
  const raw = req.params.id;
  return Array.isArray(raw) ? (raw[0] ?? "") : raw;
}

export const isellSettingsController = {
  /** Owner: how iSell is read for the agency (read only). */
  ownerView: asyncHandler(async (req: Request, res: Response) => {
    const data = await isellSettingsService.ownerView(getScope(req));
    res.setHeader("Cache-Control", "no-store");
    return successResponse(res, data, "iSell settings retrieved successfully");
  }),

  // Super Admin (mounted under /platform-admin/organizations/:id/isell)
  adminGet: asyncHandler(async (req: Request, res: Response) => {
    successResponse(res, await isellSettingsService.adminPanel(orgIdOf(req)));
  }),

  adminSetMode: asyncHandler(async (req: Request, res: Response) => {
    const { mode } = req.body as { mode: IsellMode };
    successResponse(res, await isellSettingsService.setMode(orgIdOf(req), mode, getRequestActor(req)), "iSell mode updated");
  }),

  adminUpdate: asyncHandler(async (req: Request, res: Response) => {
    successResponse(res, await isellSettingsService.update(orgIdOf(req), req.body as IsellSettingsUpdate, getRequestActor(req)), "iSell settings updated");
  }),

  adminConnect: asyncHandler(async (req: Request, res: Response) => {
    successResponse(res, await isellSettingsService.markConnected(orgIdOf(req), getRequestActor(req)), "iSell marked as connected");
  }),

  adminPause: asyncHandler(async (req: Request, res: Response) => {
    const { reason } = req.body as { reason: IsellPauseReason };
    successResponse(res, await isellSettingsService.pauseByAdmin(orgIdOf(req), reason, getRequestActor(req)), "iSell checks paused");
  }),

  adminResume: asyncHandler(async (req: Request, res: Response) => {
    successResponse(res, await isellSettingsService.resume(orgIdOf(req), getRequestActor(req)), "iSell checks resumed");
  }),
};
