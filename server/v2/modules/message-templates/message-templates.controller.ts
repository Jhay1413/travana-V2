import type { Request, Response } from "express";
import type { TemplateDraftInput } from "@shared/messages/message-centre.contract";
import { asyncHandler } from "../../utils/async-handler";
import { AppError } from "../../utils/error-handler";
import { getUserId } from "../../utils/get-user-id";
import { successResponse } from "../../utils/response";
import { getScope } from "../../utils/scope";
import { messageTemplatesService } from "./message-templates.service";
import { draftBodySchema, liveDetailsValidator, liveIdValidator,syncTemplatesBodyValidator, listTemplatesValidator } from "./message-templates.validator";

function requireOrgId(req: Request): string {
  const orgId = getScope(req).orgId;
  if (!orgId) throw new AppError("No organisation in scope", 400);
  return orgId;
}

function param(req: Request, name: string): string {
  const value = req.params[name];
  if (typeof value !== "string" || !value) throw new AppError(`Missing ${name}`, 400);
  return value;
}

/** validate() does not write back, so re-parse to get the trimmed, typed body. */
function draftInput(req: Request): TemplateDraftInput {
  const b = draftBodySchema.parse(req.body);
  return {
    channelId: b.channelId,
    name: b.name,
    category: b.category,
    header: b.header,
    body: b.body,
    footer: b.footer,
    buttonText: b.buttonText,
    details: b.details,
    ...(b.replacesTemplateName ? { replacesTemplateName: b.replacesTemplateName } : {}),
  };
}

export const messageTemplatesController = {
  // GET /api/v2/message-templates?channelId=
  list: asyncHandler(async (req: Request, res: Response) => {
    const { query } = listTemplatesValidator.parse({ query: req.query });
    return successResponse(res, await messageTemplatesService.list(requireOrgId(req), query.channelId, getUserId(req)), "Templates retrieved");
  }),

  // POST /api/v2/message-templates/sync
  sync: asyncHandler(async (req: Request, res: Response) => {
    const { body } = syncTemplatesBodyValidator.parse({ body: req.body });
    return successResponse(res, await messageTemplatesService.sync(requireOrgId(req), body.channelId, getUserId(req)), "Templates synced");
  }),

  // POST /api/v2/message-templates/drafts
  createDraft: asyncHandler(async (req: Request, res: Response) => {
    const item = await messageTemplatesService.createDraft(requireOrgId(req), getUserId(req), draftInput(req));
    return successResponse(res, item, "Draft saved", 201);
  }),

  // PUT /api/v2/message-templates/drafts/:draftId
  updateDraft: asyncHandler(async (req: Request, res: Response) => {
    const item = await messageTemplatesService.updateDraft(requireOrgId(req), getUserId(req), param(req, "draftId"), draftInput(req));
    return successResponse(res, item, "Draft saved");
  }),

  // DELETE /api/v2/message-templates/drafts/:draftId
  deleteDraft: asyncHandler(async (req: Request, res: Response) => {
    return successResponse(res, await messageTemplatesService.deleteDraft(requireOrgId(req), param(req, "draftId")), "Draft removed");
  }),

  // POST /api/v2/message-templates/drafts/:draftId/submit
  submit: asyncHandler(async (req: Request, res: Response) => {
    return successResponse(res, await messageTemplatesService.submit(requireOrgId(req), getUserId(req), param(req, "draftId")), "Template sent to Meta");
  }),

  // PUT /api/v2/message-templates/live/:templateId/details
  setLiveDetails: asyncHandler(async (req: Request, res: Response) => {
    const { body } = liveDetailsValidator.parse({ params: req.params, body: req.body });
    const item = await messageTemplatesService.setLiveDetails(requireOrgId(req), getUserId(req), param(req, "templateId"), body.channelId, body.details);
    return successResponse(res, item, "Details saved");
  }),

  // DELETE /api/v2/message-templates/live/:templateId
  removeLive: asyncHandler(async (req: Request, res: Response) => {
    const { query } = liveIdValidator.parse({ params: req.params, query: req.query });
    return successResponse(res, await messageTemplatesService.removeLive(requireOrgId(req), param(req, "templateId"), query.channelId), "Template deleted");
  }),
};
