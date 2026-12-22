import type { Request, Response } from "express";
import type { PlatformBillingModeInput, PlatformCreditInput } from "@shared/billing/platform-admin-billing.contract";
import { asyncHandler } from "../../utils/async-handler";
import { getRequestActor } from "../../utils/request-actor";
import { successResponse } from "../../utils/response";
import { platformAdminBillingService } from "./platform-admin-billing.service";

/** The :id of the route (a UUID, checked by the validator middleware before this runs). */
function orgIdOf(req: Request): string {
  const raw = req.params.id;
  return Array.isArray(raw) ? (raw[0] ?? "") : raw;
}

export const platformAdminBillingController = {
  // GET /api/v2/platform-admin/organizations/:id/billing
  get: asyncHandler(async (req: Request, res: Response) => {
    successResponse(res, await platformAdminBillingService.get(orgIdOf(req)));
  }),

  // POST /api/v2/platform-admin/organizations/:id/billing/mode
  setMode: asyncHandler(async (req: Request, res: Response) => {
    const { mode } = req.body as PlatformBillingModeInput;
    successResponse(res, await platformAdminBillingService.setMode(orgIdOf(req), mode, getRequestActor(req)), "Billing mode updated");
  }),

  // POST /api/v2/platform-admin/organizations/:id/billing/resync
  resync: asyncHandler(async (req: Request, res: Response) => {
    successResponse(res, await platformAdminBillingService.resync(orgIdOf(req), getRequestActor(req)), "Synced from Stripe");
  }),

  // POST /api/v2/platform-admin/organizations/:id/billing/credit
  credit: asyncHandler(async (req: Request, res: Response) => {
    successResponse(res, await platformAdminBillingService.grantCredit(orgIdOf(req), req.body as PlatformCreditInput, getRequestActor(req)), "Credit added");
  }),
};
