import { Router } from "express";
import { requireOrgRole } from "../../middlewares/auth/require-org-role";
import { validate } from "../../middlewares/validation.middleware";
import { agentBriefController } from "./agent-brief.controller";
import { getAgentBriefValidator, getNoteValidator, saveNoteValidator } from "./agent-brief.validator";

// Org admins only (the same as the Daily Brief); a platform admin passes the role check but the service fails closed
// (403) without an agency. The notes are for managers: an agent never reaches them.
const router = Router();

router.get("/:userId", requireOrgRole(["org_admin", "platform_admin"]), validate(getAgentBriefValidator), agentBriefController.getBrief);
router.get("/:userId/notes", requireOrgRole(["org_admin", "platform_admin"]), validate(getNoteValidator), agentBriefController.getNote);
router.put("/:userId/notes", requireOrgRole(["org_admin", "platform_admin"]), validate(saveNoteValidator), agentBriefController.saveNote);

export default router;
