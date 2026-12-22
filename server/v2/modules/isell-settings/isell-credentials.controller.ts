import type { Request, Response } from "express";
import { asyncHandler } from "../../utils/async-handler";
import { AppError } from "../../utils/error-handler";
import { getRequestActor } from "../../utils/request-actor";
import { getScope } from "../../utils/scope";
import { successResponse } from "../../utils/response";
import { isellCredentialsService, type CredentialsCaller } from "./isell-credentials.service";

// Mounted twice: for the owner at /isell-settings/credentials (the agency is the caller's own) and for a Super Admin at
// /platform-admin/organizations/:id/isell/credentials (any agency). Every reply is credentials-free and never cached.

function target(req: Request): { orgId: string; caller: CredentialsCaller } {
  const actor = getRequestActor(req);
  const raw = req.params.id;
  const paramId = Array.isArray(raw) ? raw[0] : raw;
  if (paramId) return { orgId: paramId, caller: { kind: "platform", actor } };
  const { orgId } = getScope(req);
  if (!orgId) throw new AppError("Select an organisation first", 403);
  return { orgId, caller: { kind: "owner", actor } };
}

function reply(res: Response, data: unknown, message: string): void {
  res.setHeader("Cache-Control", "no-store");
  successResponse(res, data, message);
}

export const isellCredentialsController = {
  get: asyncHandler(async (req: Request, res: Response) => {
    const { orgId } = target(req);
    reply(res, await isellCredentialsService.view(orgId), "iSell login retrieved successfully");
  }),

  save: asyncHandler(async (req: Request, res: Response) => {
    const { orgId, caller } = target(req);
    const { username, password } = req.body as { username: string; password: string };
    reply(res, await isellCredentialsService.save(orgId, { username, password }, caller), "iSell login saved");
  }),

  remove: asyncHandler(async (req: Request, res: Response) => {
    const { orgId, caller } = target(req);
    reply(res, await isellCredentialsService.remove(orgId, caller), "iSell login removed");
  }),

  testLogin: asyncHandler(async (req: Request, res: Response) => {
    const { orgId, caller } = target(req);
    reply(res, await isellCredentialsService.testLogin(orgId, caller), "iSell login tested");
  }),

  resetTradingName: asyncHandler(async (req: Request, res: Response) => {
    const { orgId, caller } = target(req);
    reply(res, await isellCredentialsService.resetTradingName(orgId, caller), "iSell trading name reset");
  }),

  confirmTradingName: asyncHandler(async (req: Request, res: Response) => {
    const { orgId, caller } = target(req);
    reply(res, await isellCredentialsService.confirmTradingName(orgId, caller), "iSell trading name confirmed");
  }),
};
