import type { Request, Response } from "express";
import { asyncHandler } from "../../utils/async-handler";
import { successResponse } from "../../utils/response";
import { AppError } from "../../utils/error-handler";
import { getUserId } from "../../utils/get-user-id";
import { dealFinderService } from "./deal-finder.service";
import { parseDealFinderListQuery, parseDealFinderPostBody, type DealFinderPresignBody } from "./deal-finder.validator";

function userIdOf(req: Request): string {
  const userId = getUserId(req);
  if (!userId) throw new AppError("Unauthorized", 401);
  return userId;
}

export const dealFinderController = {
  list: asyncHandler(async (req: Request, res: Response) => {
    const page = await dealFinderService.list(userIdOf(req), parseDealFinderListQuery(req.query));
    return successResponse(res, page, "Deals retrieved successfully");
  }),

  getById: asyncHandler(async (req: Request, res: Response) => {
    const { id } = req.params as { id: string };
    return successResponse(res, await dealFinderService.getOwn(userIdOf(req), id), "Deal retrieved successfully");
  }),

  create: asyncHandler(async (req: Request, res: Response) => {
    const post = await dealFinderService.create(userIdOf(req), parseDealFinderPostBody(req.body));
    return successResponse(res, post, "Deal saved successfully", 201);
  }),

  update: asyncHandler(async (req: Request, res: Response) => {
    const { id } = req.params as { id: string };
    const result = await dealFinderService.update(userIdOf(req), id, parseDealFinderPostBody(req.body));
    return successResponse(res, result, "Deal updated successfully");
  }),

  remove: asyncHandler(async (req: Request, res: Response) => {
    const { id } = req.params as { id: string };
    return successResponse(res, await dealFinderService.remove(userIdOf(req), id), "Deal removed successfully");
  }),

  presign: asyncHandler(async (req: Request, res: Response) => {
    const { files } = req.body as DealFinderPresignBody;
    return successResponse(res, await dealFinderService.presignUploads(userIdOf(req), files), "Upload URLs generated successfully");
  }),

  airports: asyncHandler(async (_req: Request, res: Response) => {
    return successResponse(res, await dealFinderService.listAirports(), "Airports retrieved successfully");
  }),

  tourOperators: asyncHandler(async (_req: Request, res: Response) => {
    return successResponse(res, await dealFinderService.listTourOperators(), "Tour operators retrieved successfully");
  }),

  supplierScrapers: asyncHandler(async (_req: Request, res: Response) => {
    return successResponse(res, await dealFinderService.listSuppliers(), "Supplier scrapers retrieved");
  }),

  importPage: asyncHandler(async (req: Request, res: Response) => {
    const { data, message } = await dealFinderService.importPage(userIdOf(req), req.body);
    return successResponse(res, data, message);
  }),

  mapToIds: asyncHandler(async (req: Request, res: Response) => {
    const result = await dealFinderService.mapToIds(userIdOf(req), req.body);
    return successResponse(res, result, "Mapped successfully");
  }),
};
