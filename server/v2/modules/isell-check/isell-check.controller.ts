import type { Request, Response } from "express";
import { asyncHandler } from "../../utils/async-handler";
import { AppError } from "../../utils/error-handler";
import { getScope } from "../../utils/scope";
import { successResponse } from "../../utils/response";
import { isellSettingsService } from "../isell-settings/isell-settings.service";
import { isellCheckRequestService } from "./isell-check-request.service";
import { isellCheckService } from "./isell-check.service";
import type { IsellCheckInput, ParsedIsellCheck } from "./isell-check.types";

/** The agency token that authenticated the request (requireIntegrationToken ran first); 401 if somehow absent. */
function tokenOf(req: Request): { id: string; orgId: string } {
  const token = req.integrationToken;
  // The platform token has no agency: it never reaches the agency endpoints (requireAgencyToken), and never gets past here.
  if (!token || token.kind !== "isell_check" || !token.orgId) throw new AppError("Unauthorized", 401);
  return { id: token.id, orgId: token.orgId };
}

/** The agency token, and only while the agency's own Grok Bot is the one reading iSell (mode byo_grok, plan has the feature). */
async function ownGrokOf(req: Request): Promise<{ id: string; orgId: string }> {
  const token = tokenOf(req);
  await isellSettingsService.assertOwnGrokAllowed(token.orgId);
  return token;
}

// Machine-to-machine API (Grok Bot): plain JSON, no staff envelope, never any personal data in a reply (the server logs
// JSON replies). The request body was already validated and reduced by validateSingleCheck / validateBatchChecks.
export const isellCheckController = {
  submit: asyncHandler(async (req: Request, res: Response) => {
    const token = await ownGrokOf(req);
    const result = await isellCheckService.submit(token.orgId, token.id, req.body as IsellCheckInput);
    res.setHeader("Cache-Control", "no-store");
    res.status(result.status === "created" ? 201 : 200).json({
      isell_reference: (req.body as IsellCheckInput).haysRef,
      status: result.status,
      check_id: result.checkId,
      flags: result.serverFlags,
    });
  }),

  batch: asyncHandler(async (req: Request, res: Response) => {
    const token = await ownGrokOf(req);
    const { items } = req.body as { items: ParsedIsellCheck[] };
    const results = await isellCheckService.submitBatch(token.orgId, token.id, items);
    res.setHeader("Cache-Control", "no-store");
    res.status(200).json({ results });
  }),

  readBack: asyncHandler(async (req: Request, res: Response) => {
    const token = await ownGrokOf(req);
    const data = await isellCheckService.readBack(token.orgId, String(req.params.ref));
    res.setHeader("Cache-Control", "no-store");
    res.status(200).json(data);
  }),

  pending: asyncHandler(async (req: Request, res: Response) => {
    const token = await ownGrokOf(req);
    const checks = await isellCheckService.pendingChecks(token.orgId);
    res.setHeader("Cache-Control", "no-store");
    res.status(200).json({ checks });
  }),

  /** Staff: "Check iSell now" for one booking. */
  requestCheck: asyncHandler(async (req: Request, res: Response) => {
    const data = await isellCheckRequestService.requestNow(getScope(req), String(req.params.bookingId));
    res.setHeader("Cache-Control", "no-store");
    return successResponse(res, data, "The check has been queued and will run within a couple of minutes", 201);
  }),

  /** Staff: the iSell panel of one booking. */
  forBooking: asyncHandler(async (req: Request, res: Response) => {
    const data = await isellCheckService.forBooking(getScope(req), String(req.params.bookingId));
    res.setHeader("Cache-Control", "no-store");
    return successResponse(res, data, "iSell checks retrieved successfully");
  }),
};
