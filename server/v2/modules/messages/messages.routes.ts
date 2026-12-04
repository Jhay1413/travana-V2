import { Router } from "express";
import { rejectPortalConversationId } from "../../middlewares/reject-portal-conversation-id.middleware";
import { attachmentUpload, messagesController as m } from "./messages.controller";

const router = Router();

// Everything below is SendSeven-backed: a portal chat's "portal:<clientId>" id must never reach it.
router.use(rejectPortalConversationId);

// Static paths before the /:message_id param.
router.get("/", m.list);
router.post("/", m.send);
router.post("/internal-notes", m.createInternalNote);
router.get("/mention-users", m.mentionUsers);
router.post("/attachments/upload", attachmentUpload.single("file"), m.uploadAttachment);
router.get("/attachments/:attachment_id/download", m.downloadAttachment);

router.get("/:message_id", m.getById);
router.post("/:message_id/react", m.react);
router.delete("/:message_id/react", m.removeReaction);
router.post("/:message_id/translate", m.translate);

export default router;
