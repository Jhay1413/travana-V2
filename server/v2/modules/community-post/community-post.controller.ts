import type { Request, Response } from "express";
import { asyncHandler } from "../../utils/async-handler";
import { successResponse } from "../../utils/response";
import { getScope } from "../../utils/scope";
import { communityPostDetailsService } from "./community-post.details.service";
import { communityPostService } from "./community-post.service";
import { parseCommunityAdminListQuery, parseCommunityListQuery } from "./community-post.validator";

export const communityPostController = {
  list: asyncHandler(async (req: Request, res: Response) => {
    const page = await communityPostService.list(parseCommunityListQuery(req.query), getScope(req));
    return successResponse(res, page, "Community posts retrieved successfully");
  }),

  getById: asyncHandler(async (req: Request, res: Response) => {
    const { id } = req.params as { id: string };
    return successResponse(res, await communityPostService.getById(id, getScope(req)), "Community post retrieved successfully");
  }),

  getDetails: asyncHandler(async (req: Request, res: Response) => {
    const { id } = req.params as { id: string };
    return successResponse(res, await communityPostDetailsService.getDetails(id), "Community post details retrieved successfully");
  }),

  addToSocial: asyncHandler(async (req: Request, res: Response) => {
    const { id } = req.params as { id: string };
    const result = await communityPostService.addToSocial(id, getScope(req));
    return successResponse(res, result, result.alreadyAdded ? "Already in your social posts" : "Added to social posts");
  }),

  adminList: asyncHandler(async (req: Request, res: Response) => {
    const page = await communityPostService.adminList(parseCommunityAdminListQuery(req.query));
    return successResponse(res, page, "Community posts retrieved successfully");
  }),

  adminSetStatus: asyncHandler(async (req: Request, res: Response) => {
    const { id } = req.params as { id: string };
    const { status } = req.body as { status: "active" | "hidden" };
    return successResponse(res, await communityPostService.adminSetStatus(id, status), "Community post updated successfully");
  }),
};
