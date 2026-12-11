import { Router } from "express";
import { validate } from "../../middlewares/validation.middleware";
import { messageCentrePageGuard } from "../message-centre/message-centre.roles";
import { messageTemplatesController as c } from "./message-templates.controller";
import {
  createDraftValidator,
  draftIdValidator,
  liveDetailsValidator,
  liveIdValidator,
  listTemplatesValidator,
  syncTemplatesBodyValidator,
  updateDraftValidator,
} from "./message-templates.validator";

const router = Router();

// Managers only, never homeworkers; applies to every route below.
router.use(...messageCentrePageGuard);

router.get("/", validate(listTemplatesValidator), c.list);
router.post("/sync", validate(syncTemplatesBodyValidator), c.sync);
router.post("/drafts", validate(createDraftValidator), c.createDraft);
router.put("/drafts/:draftId", validate(updateDraftValidator), c.updateDraft);
router.delete("/drafts/:draftId", validate(draftIdValidator), c.deleteDraft);
router.post("/drafts/:draftId/submit", validate(draftIdValidator), c.submit);
router.put("/live/:templateId/details", validate(liveDetailsValidator), c.setLiveDetails);
router.delete("/live/:templateId", validate(liveIdValidator), c.removeLive);

export default router;
