import { Router } from "express";
import { validate } from "../../middlewares/validation.middleware";
import { refuseAllRoles } from "../../middlewares/auth/require-org-role";
import { knowledgeBaseController as c } from "./knowledge-base.controller";
import { createKnowledgeValidator, updateKnowledgeValidator, idParamValidator } from "./knowledge-base.validator";

const router = Router();

// The knowledge base is managed by the Super Admin per agency, through
// /api/v2/platform-admin/organizations/:id/knowledge-base. These agency-side routes are refused for EVERY caller:
// an impersonating Super Admin carries the org_admin role, and a non-impersonating one has no agency (orgId '').
router.use(refuseAllRoles("The knowledge base is managed by the Super Admin"));

router.get("/", c.list);
router.post("/", validate(createKnowledgeValidator), c.create);
router.put("/:id", validate(updateKnowledgeValidator), c.update);
router.delete("/:id", validate(idParamValidator), c.remove);

export default router;
