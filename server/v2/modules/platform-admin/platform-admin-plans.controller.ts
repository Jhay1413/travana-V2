import type { Request, Response } from 'express';
import { asyncHandler } from '../../utils/async-handler';
import { successResponse } from '../../utils/response';
import { getRequestActor } from '../../utils/request-actor';
import { platformAdminPlansService } from './platform-admin-plans.service';
import type { CreatePlanInput, UpdatePlanInput } from '@shared/billing/plan.contract';

function codeParam(req: Request): string {
  const raw = req.params.code;
  return Array.isArray(raw) ? raw[0] : raw;
}

export const platformAdminPlansController = {
  list: asyncHandler(async (_req: Request, res: Response) => {
    successResponse(res, await platformAdminPlansService.list());
  }),

  create: asyncHandler(async (req: Request, res: Response) => {
    const data = await platformAdminPlansService.create(req.body as CreatePlanInput, getRequestActor(req));
    successResponse(res, data, 'Plan created', 201);
  }),

  update: asyncHandler(async (req: Request, res: Response) => {
    const data = await platformAdminPlansService.update(codeParam(req), req.body as UpdatePlanInput, getRequestActor(req));
    successResponse(res, data, 'Plan updated');
  }),

  stripeStatus: asyncHandler(async (_req: Request, res: Response) => {
    successResponse(res, platformAdminPlansService.stripeStatus());
  }),

  syncStripe: asyncHandler(async (req: Request, res: Response) => {
    const data = await platformAdminPlansService.syncStripe(codeParam(req), getRequestActor(req));
    successResponse(res, data, 'Plan synced to Stripe');
  }),

  archive: asyncHandler(async (req: Request, res: Response) => {
    const data = await platformAdminPlansService.archive(codeParam(req), getRequestActor(req));
    successResponse(res, data, 'Plan archived');
  }),
};
