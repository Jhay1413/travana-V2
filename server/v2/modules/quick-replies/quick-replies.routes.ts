import { Router } from "express";
import { validate } from "../../middlewares/validation.middleware";
import { sendSevenContext } from "../conversation-integration/conversation-integration.middleware";
import { messageCentrePageGuard } from "../message-centre/message-centre.roles";
import { quickRepliesController } from "./quick-replies.controller";
import {
  availableQuickRepliesValidator,
  createQuickReplyValidator,
  deleteQuickReplyValidator,
  renderQuickReplyValidator,
  updateQuickReplyValidator,
} from "./quick-replies.validator";

const router = Router();

// No router-wide page-role guard on purpose: GET /available and POST /:id/render must be reachable by any
// non-homeworker staff (the Inbox composer; the mount already denies homeworkers). The management routes
// (list, create, update, delete) apply `messageCentrePageGuard` themselves.

router.get("/available", validate(availableQuickRepliesValidator), quickRepliesController.available);
// sendSevenContext: render may look a conversation up in the caller's own SendSeven workspace to find its client.
router.post("/:id/render", validate(renderQuickReplyValidator), sendSevenContext, quickRepliesController.render);

router.get("/", ...messageCentrePageGuard, quickRepliesController.list);
router.post("/", ...messageCentrePageGuard, validate(createQuickReplyValidator), quickRepliesController.create);
router.put("/:id", ...messageCentrePageGuard, validate(updateQuickReplyValidator), quickRepliesController.update);
router.delete("/:id", ...messageCentrePageGuard, validate(deleteQuickReplyValidator), quickRepliesController.remove);

export default router;
