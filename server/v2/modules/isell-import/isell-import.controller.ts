import type { Request, Response } from "express";
import type { IsellImportResolveInput } from "@shared/isell-import/isell-import.contract";
import { asyncHandler } from "../../utils/async-handler";
import { getScope } from "../../utils/scope";
import { successResponse } from "../../utils/response";
import { isellImportService } from "./isell-import.service";

// HTTP only. Replies can hold a lead's contact details (the check screen), so the router keeps them out of the request log.
export const isellImportController = {
  create: asyncHandler(async (req: Request, res: Response) => {
    const { hays_ref } = req.body as { hays_ref: string };
    const out = await isellImportService.start(getScope(req), hays_ref);
    // 201 for a new import; 200 when an open import of the same HAY was returned.
    return successResponse(res, out.detail, "iSell import", out.isNew ? 201 : 200);
  }),

  /** "Fill from iSell": read only, always a fresh read (a POST so no cache answers for it). */
  preview: asyncHandler(async (req: Request, res: Response) => {
    const { hays_ref } = req.body as { hays_ref: string };
    return successResponse(res, await isellImportService.preview(getScope(req), hays_ref), "iSell booking read");
  }),

  availability: asyncHandler(async (req: Request, res: Response) => {
    return successResponse(res, await isellImportService.availability(getScope(req)), "iSell availability retrieved");
  }),

  list: asyncHandler(async (req: Request, res: Response) => {
    return successResponse(res, await isellImportService.list(getScope(req)), "iSell imports retrieved");
  }),

  get: asyncHandler(async (req: Request, res: Response) => {
    return successResponse(res, await isellImportService.get(getScope(req), String(req.params.id)), "iSell import retrieved");
  }),

  resolve: asyncHandler(async (req: Request, res: Response) => {
    return successResponse(res, await isellImportService.resolve(getScope(req), String(req.params.id), req.body as IsellImportResolveInput), "iSell import checked");
  }),

  cancel: asyncHandler(async (req: Request, res: Response) => {
    return successResponse(res, await isellImportService.cancel(getScope(req), String(req.params.id)), "iSell import cancelled");
  }),
};
