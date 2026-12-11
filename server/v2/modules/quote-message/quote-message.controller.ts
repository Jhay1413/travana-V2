import type { Request, Response } from "express";
import { AppError } from "../../utils/error-handler";
import { asyncHandler } from "../../utils/async-handler";
import { getUserId } from "../../utils/get-user-id";
import { getScope } from "../../utils/scope";
import { successResponse } from "../../utils/response";
import { quoteMessageService } from "./quote-message.service";
import type { QuoteMessageSaveInput } from "./quote-message.types";

// HTTP only. The organisation always comes from the caller's scope, never from the request.
function requireOrgId(req: Request): string {
  const orgId = getScope(req).orgId;
  if (!orgId) throw new AppError("No organisation in scope", 400);
  return orgId;
}

function requireUserId(req: Request): string {
  const userId = getUserId(req);
  if (!userId) throw new AppError("Unauthorized", 401);
  return userId;
}

export const quoteMessageController = {
  get: asyncHandler(async (req: Request, res: Response) => {
    const data = await quoteMessageService.get(requireOrgId(req));
    return successResponse(res, data, "Quote message retrieved");
  }),

  save: asyncHandler(async (req: Request, res: Response) => {
    const data = await quoteMessageService.save(requireOrgId(req), req.body as QuoteMessageSaveInput, getUserId(req) ?? null);
    return successResponse(res, data, "Quote message saved");
  }),

  render: asyncHandler(async (req: Request, res: Response) => {
    const { quoteId, clientId } = req.query as { quoteId: string; clientId: string };
    const data = await quoteMessageService.render(requireOrgId(req), requireUserId(req), getScope(req), quoteId, clientId);
    return successResponse(res, data, "Quote message rendered");
  }),

  test: asyncHandler(async (req: Request, res: Response) => {
    const data = await quoteMessageService.testSend(requireOrgId(req), requireUserId(req));
    return successResponse(res, data, data.status === "sent" ? "Test message sent" : "Test message not sent");
  }),
};
