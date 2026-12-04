import { Router } from "express";
import { validate } from "../../middlewares/validation.middleware";
import { portalInboxController as c } from "./portal-inbox.controller";
import {
  assignPortalConversationValidator,
  listPortalConversationsQueryValidator,
  listPortalMessagesValidator,
  portalConversationIdParamValidator,
  replyPortalConversationValidator,
  setPortalConversationTypeValidator,
  snoozePortalConversationValidator,
} from "./portal-inbox.validator";

const router = Router();

// Mounted like the SendSeven-backed Inbox (authenticated, non-homeworker staff) but WITHOUT the SendSeven context:
// portal chats are our own data and must work for an agency that has no SendSeven set up.

// Collection-level (static paths before the /:conversation_id param).
router.get("/", validate(listPortalConversationsQueryValidator), c.list);
router.get("/badge-counts", c.badgeCounts);

// Single conversation: "portal:<clientId>".
router.get("/:conversation_id", validate(portalConversationIdParamValidator), c.getById);
router.get("/:conversation_id/messages", validate(listPortalMessagesValidator), c.listMessages);
router.post("/:conversation_id/messages", validate(replyPortalConversationValidator), c.reply);
router.post("/:conversation_id/read", validate(portalConversationIdParamValidator), c.markRead);
router.post("/:conversation_id/unread", validate(portalConversationIdParamValidator), c.markUnread);
router.post("/:conversation_id/assign/:user_id", validate(assignPortalConversationValidator), c.assign);
router.delete("/:conversation_id/assign", validate(portalConversationIdParamValidator), c.unassign);
router.post("/:conversation_id/snooze", validate(snoozePortalConversationValidator), c.snooze);
router.delete("/:conversation_id/snooze", validate(portalConversationIdParamValidator), c.unsnooze);
router.post("/:conversation_id/close", validate(portalConversationIdParamValidator), c.close);
router.post("/:conversation_id/reopen", validate(portalConversationIdParamValidator), c.reopen);
router.patch("/:conversation_id/type", validate(setPortalConversationTypeValidator), c.setType);

export default router;
