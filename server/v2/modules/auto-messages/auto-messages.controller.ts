import type { Request, Response } from "express";
import type { AutoMessageKey, AutoMessageUpdate } from "@shared/messages/message-centre.contract";
import { asyncHandler } from "../../utils/async-handler";
import { AppError } from "../../utils/error-handler";
import { getUserId } from "../../utils/get-user-id";
import { successResponse } from "../../utils/response";
import { getScope } from "../../utils/scope";
import { autoMessagesService } from "./auto-messages.service";

function requireOrgId(req: Request): string {
  const orgId = getScope(req).orgId;
  if (!orgId) throw new AppError("No organisation in scope", 400);
  return orgId;
}

const keyOf = (req: Request): AutoMessageKey => req.params.key as AutoMessageKey;

export const autoMessagesController = {
  // GET /api/v2/auto-messages
  list: asyncHandler(async (req: Request, res: Response) => {
    return successResponse(res, await autoMessagesService.list(requireOrgId(req)), "Automatic messages retrieved");
  }),

  // PUT /api/v2/auto-messages/:key
  update: asyncHandler(async (req: Request, res: Response) => {
    const data = await autoMessagesService.update(requireOrgId(req), keyOf(req), req.body as AutoMessageUpdate, getUserId(req));
    return successResponse(res, data, "Automatic message saved");
  }),

  // PUT /api/v2/auto-messages/:key/switch
  setSwitch: asyncHandler(async (req: Request, res: Response) => {
    const { on } = req.body as { on: boolean };
    return successResponse(res, await autoMessagesService.setSwitch(requireOrgId(req), keyOf(req), on, getUserId(req)), "Automatic message updated");
  }),

  // PUT /api/v2/auto-messages/quiet-hours
  setQuietHours: asyncHandler(async (req: Request, res: Response) => {
    const { on } = req.body as { on: boolean };
    return successResponse(res, await autoMessagesService.setQuietHours(requireOrgId(req), on, getUserId(req)), "Quiet hours saved");
  }),

  // GET /api/v2/auto-messages/:key/upcoming
  upcoming: asyncHandler(async (req: Request, res: Response) => {
    return successResponse(res, await autoMessagesService.upcoming(requireOrgId(req), keyOf(req)), "Coming up retrieved");
  }),

  // POST /api/v2/auto-messages/:key/test  (no body: it goes to the caller's own saved mobile number)
  test: asyncHandler(async (req: Request, res: Response) => {
    return successResponse(res, await autoMessagesService.testSend(requireOrgId(req), getUserId(req), keyOf(req)), "Test send finished");
  }),
};
