import type { Request, Response } from "express";
import { asyncHandler } from "../../utils/async-handler";
import { successResponse } from "../../utils/response";
import { getScope } from "../../utils/scope";
import { portalInboxService } from "./portal-inbox.service";
import { parseListQuery, parseMessagesQuery } from "./portal-inbox.validator";
import type { ConversationType } from "./portal-inbox.types";

const idOf = (req: Request): string => String(req.params.conversation_id).trim();

export const portalInboxController = {
  // GET /api/v2/portal-conversations
  list: asyncHandler(async (req: Request, res: Response) => {
    const { orgId, userId } = getScope(req);
    return successResponse(res, await portalInboxService.listConversations(orgId, userId, parseListQuery(req.query)), "Portal conversations retrieved");
  }),

  // GET /api/v2/portal-conversations/badge-counts
  badgeCounts: asyncHandler(async (req: Request, res: Response) => {
    const { orgId, userId } = getScope(req);
    return successResponse(res, await portalInboxService.badgeCounts(orgId, userId), "Portal badge counts retrieved");
  }),

  // GET /api/v2/portal-conversations/:conversation_id
  getById: asyncHandler(async (req: Request, res: Response) => {
    const { orgId } = getScope(req);
    return successResponse(res, await portalInboxService.getConversation(orgId, idOf(req)), "Portal conversation retrieved");
  }),

  // GET /api/v2/portal-conversations/:conversation_id/messages
  listMessages: asyncHandler(async (req: Request, res: Response) => {
    const { orgId } = getScope(req);
    const { limit, before } = parseMessagesQuery(req.query);
    return successResponse(res, await portalInboxService.listMessages(orgId, idOf(req), limit, before), "Portal messages retrieved");
  }),

  // POST /api/v2/portal-conversations/:conversation_id/messages
  reply: asyncHandler(async (req: Request, res: Response) => {
    const { orgId, userId } = getScope(req);
    const { text } = req.body as { text: string };
    return successResponse(res, await portalInboxService.reply(orgId, userId, idOf(req), text), "Message sent", 201);
  }),

  // POST /api/v2/portal-conversations/:conversation_id/read
  markRead: asyncHandler(async (req: Request, res: Response) => {
    const { orgId } = getScope(req);
    return successResponse(res, await portalInboxService.markRead(orgId, idOf(req)), "Marked read");
  }),

  // POST /api/v2/portal-conversations/:conversation_id/unread
  markUnread: asyncHandler(async (req: Request, res: Response) => {
    const { orgId } = getScope(req);
    return successResponse(res, await portalInboxService.markUnread(orgId, idOf(req)), "Marked unread");
  }),

  // POST /api/v2/portal-conversations/:conversation_id/assign/:user_id
  assign: asyncHandler(async (req: Request, res: Response) => {
    const { orgId } = getScope(req);
    return successResponse(res, await portalInboxService.assign(orgId, idOf(req), String(req.params.user_id).trim()), "Conversation assigned");
  }),

  // DELETE /api/v2/portal-conversations/:conversation_id/assign
  unassign: asyncHandler(async (req: Request, res: Response) => {
    const { orgId } = getScope(req);
    return successResponse(res, await portalInboxService.unassign(orgId, idOf(req)), "Conversation unassigned");
  }),

  // POST /api/v2/portal-conversations/:conversation_id/snooze
  snooze: asyncHandler(async (req: Request, res: Response) => {
    const { orgId } = getScope(req);
    const { snoozed_until } = req.body as { snoozed_until: string };
    return successResponse(res, await portalInboxService.snooze(orgId, idOf(req), new Date(snoozed_until)), "Conversation snoozed");
  }),

  // DELETE /api/v2/portal-conversations/:conversation_id/snooze
  unsnooze: asyncHandler(async (req: Request, res: Response) => {
    const { orgId } = getScope(req);
    return successResponse(res, await portalInboxService.unsnooze(orgId, idOf(req)), "Snooze cleared");
  }),

  // POST /api/v2/portal-conversations/:conversation_id/close  (Done)
  close: asyncHandler(async (req: Request, res: Response) => {
    const { orgId } = getScope(req);
    return successResponse(res, await portalInboxService.done(orgId, idOf(req)), "Conversation marked done");
  }),

  // POST /api/v2/portal-conversations/:conversation_id/reopen
  reopen: asyncHandler(async (req: Request, res: Response) => {
    const { orgId } = getScope(req);
    return successResponse(res, await portalInboxService.reopen(orgId, idOf(req)), "Conversation reopened");
  }),

  // PATCH /api/v2/portal-conversations/:conversation_id/type
  setType: asyncHandler(async (req: Request, res: Response) => {
    const { orgId } = getScope(req);
    const { conversation_type } = req.body as { conversation_type: ConversationType | "" | null };
    return successResponse(res, await portalInboxService.setType(orgId, idOf(req), conversation_type || null), "Conversation type updated");
  }),
};
