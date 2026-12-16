import { Request, Response } from "express";
import { socialPostService } from "./social-post.service";
import { socialPostUploadService } from "./social-post-upload.service";
import { successResponse } from "../../utils/response";
import { asyncHandler } from "../../utils/async-handler";
import type { CreateGeneralPostInput, PresignGeneralPostImageInput, UpdateSocialPostInput } from "./social-post.types";
import { getScope } from "../../utils/scope";
import { parseExistingImageIdsField, parseImageOrderField, sanitizeUrlInput } from "./media-order";
import { parseAccountIdsField, parseGeneralCountsQuery, parseGeneralListQuery } from "./social-post.validator";

export const socialPostController = {
  createGeneralPost: asyncHandler(async (req: Request, res: Response) => {
    const deal = await socialPostService.createGeneralPost(getScope(req), req.body as CreateGeneralPostInput);
    return successResponse(res, deal, "General post created successfully", 201);
  }),

  listGeneralPosts: asyncHandler(async (req: Request, res: Response) => {
    const page = await socialPostService.listGeneralPosts(parseGeneralListQuery(req.query), getScope(req));
    return successResponse(res, page, "General posts retrieved successfully");
  }),

  getGeneralPost: asyncHandler(async (req: Request, res: Response) => {
    const { id } = req.params as { id: string };
    const post = await socialPostService.getGeneralPost(id, getScope(req));
    return successResponse(res, post, "General post retrieved successfully");
  }),

  getGeneralPostStatusCounts: asyncHandler(async (req: Request, res: Response) => {
    const counts = await socialPostService.getGeneralPostStatusCounts(parseGeneralCountsQuery(req.query), getScope(req));
    return successResponse(res, counts, "General post status counts retrieved successfully");
  }),

  presignGeneralPostImages: asyncHandler(async (req: Request, res: Response) => {
    const { files } = req.body as { files: PresignGeneralPostImageInput[] };
    const results = await socialPostUploadService.presignUploads(files, getScope(req));
    return successResponse(res, results, "Upload URLs generated successfully");
  }),

  generatePost: asyncHandler(async (req: Request, res: Response) => {
    const deal = await socialPostService.generatePost(req.body, getScope(req));
    return successResponse(res, deal, "Post generated successfully", 201);
  }),

  getByQuoteId: asyncHandler(async (req: Request, res: Response) => {
    const { quoteId } = req.params as { quoteId: string };
    const deal = await socialPostService.getTravelDealByQuoteId(quoteId, getScope(req));
    return successResponse(res, deal, "Travel deal retrieved successfully");
  }),

  update: asyncHandler(async (req: Request, res: Response) => {
    const { id } = req.params as { id: string };
    const deal = await socialPostService.updateTravelDeal(id, req.body as UpdateSocialPostInput, getScope(req));
    return successResponse(res, deal, "Travel deal updated successfully");
  }),

  schedulePost: asyncHandler(async (req: Request, res: Response) => {
    const { id } = req.params as { id: string };
    const postSchedule = req.body.postSchedule as string;
    if (!postSchedule || isNaN(new Date(postSchedule).getTime())) {
      return res.status(400).json({ success: false, message: "Invalid or missing postSchedule" });
    }
    // Local wall-clock string for OnlySocials; falls back to the UTC value for old clients.
    const postScheduleLocal = (req.body.postScheduleLocal as string) || postSchedule;
    const existingImageIds = parseExistingImageIdsField(req.body.existingImageIds);
    let imageUrls: unknown = [];
    try { imageUrls = JSON.parse(req.body.imageUrls || "[]"); } catch { imageUrls = []; }
    const { urls, dropped, order } = sanitizeUrlInput(imageUrls, parseImageOrderField(req.body.imageOrder));
    const newFiles = (req.files as Express.Multer.File[]) || [];
    const { deal, failedImageUrls: failedUploads, autoUpscale } = await socialPostService.schedulePost(id, postSchedule, postScheduleLocal, existingImageIds, newFiles, urls, getScope(req), order, parseAccountIdsField(req.body.accountIds));
    // Dropped (unacceptable) entries are reported with the ones that failed to upload.
    const failedImageUrls = [...dropped, ...failedUploads];
    const message = failedImageUrls.length
      ? `Post scheduled, but ${failedImageUrls.length} image(s) failed to upload`
      : "Post scheduled successfully";
    return successResponse(res, { ...deal, failedImageUrls, autoUpscale }, message);
  }),

  reschedulePost: asyncHandler(async (req: Request, res: Response) => {
    const { id } = req.params as { id: string };
    const postSchedule = req.body.postSchedule as string;
    if (!postSchedule || isNaN(new Date(postSchedule).getTime())) {
      return res.status(400).json({ success: false, message: "Invalid or missing postSchedule" });
    }
    // Local wall-clock string for OnlySocials; falls back to the UTC value for old clients.
    const postScheduleLocal = (req.body.postScheduleLocal as string) || postSchedule;
    const postContent = (req.body.postContent as string) || "";
    const existingImageIds = parseExistingImageIdsField(req.body.existingImageIds);
    let imageUrls: unknown = [];
    try { imageUrls = JSON.parse(req.body.imageUrls || "[]"); } catch { imageUrls = []; }
    const { urls, dropped, order } = sanitizeUrlInput(imageUrls, parseImageOrderField(req.body.imageOrder));
    const newFiles = (req.files as Express.Multer.File[]) || [];
    const { deal, failedImageUrls: failedUploads, autoUpscale } = await socialPostService.reschedulePost(id, postSchedule, postScheduleLocal, existingImageIds, newFiles, postContent, urls, getScope(req), order, parseAccountIdsField(req.body.accountIds));
    // Dropped (unacceptable) entries are reported with the ones that failed to upload.
    const failedImageUrls = [...dropped, ...failedUploads];
    const message = failedImageUrls.length
      ? `Post rescheduled, but ${failedImageUrls.length} image(s) failed to upload`
      : "Post rescheduled successfully";
    return successResponse(res, { ...deal, failedImageUrls, autoUpscale }, message);
  }),

  deleteScheduledPost: asyncHandler(async (req: Request, res: Response) => {
    const { id } = req.params as { id: string };
    const deal = await socialPostService.deleteScheduledPost(id, getScope(req));
    return successResponse(res, deal, "Scheduled post deleted successfully");
  }),

  deleteGeneralPost: asyncHandler(async (req: Request, res: Response) => {
    const { id } = req.params as { id: string };
    await socialPostService.deleteGeneralPost(id, getScope(req));
    return successResponse(res, null, "General post deleted successfully");
  }),

  uploadMedia: asyncHandler(async (req: Request, res: Response) => {
    const files = req.files as Express.Multer.File[];
    const media = await socialPostService.uploadMedia(files);
    return successResponse(res, media, "Media uploaded successfully", 201);
  }),

  getPostMedia: asyncHandler(async (req: Request, res: Response) => {
    const { id } = req.params as { id: string };
    const media = await socialPostService.getPostMedia(id, getScope(req));
    return successResponse(res, media, "Media retrieved successfully");
  }),

  getQuoteImages: asyncHandler(async (req: Request, res: Response) => {
    const { quoteId } = req.params as { quoteId: string };
    const images = await socialPostService.getQuoteImages(quoteId, getScope(req));
    return successResponse(res, images, "Quote images retrieved successfully");
  }),
};
