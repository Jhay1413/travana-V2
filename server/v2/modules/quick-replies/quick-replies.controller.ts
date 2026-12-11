import type { Request, Response } from "express";
import { asyncHandler } from "../../utils/async-handler";
import { successResponse } from "../../utils/response";
import { getScope } from "../../utils/scope";
import { quickRepliesService } from "./quick-replies.service";
import type { QuickReplyInput, RenderTarget, ReplyChannel } from "./quick-replies.types";

// HTTP only. The validators have already checked every body, param and query; orgId and userId come from the scope.

export const quickRepliesController = {
  list: asyncHandler(async (req: Request, res: Response) => {
    return successResponse(res, await quickRepliesService.list(getScope(req)), "Ready-made replies retrieved");
  }),

  available: asyncHandler(async (req: Request, res: Response) => {
    const channel = req.query.channel as ReplyChannel | undefined;
    return successResponse(res, await quickRepliesService.available(getScope(req), channel), "Ready-made replies retrieved");
  }),

  create: asyncHandler(async (req: Request, res: Response) => {
    const reply = await quickRepliesService.create(getScope(req), req.body as QuickReplyInput);
    return successResponse(res, reply, "Ready-made reply created", 201);
  }),

  update: asyncHandler(async (req: Request, res: Response) => {
    const reply = await quickRepliesService.update(getScope(req), String(req.params.id), req.body as QuickReplyInput);
    return successResponse(res, reply, "Ready-made reply updated");
  }),

  remove: asyncHandler(async (req: Request, res: Response) => {
    return successResponse(res, await quickRepliesService.remove(getScope(req), String(req.params.id)), "Ready-made reply deleted");
  }),

  render: asyncHandler(async (req: Request, res: Response) => {
    const result = await quickRepliesService.render(getScope(req), String(req.params.id), req.body as RenderTarget);
    return successResponse(res, result, "Ready-made reply prepared");
  }),
};
