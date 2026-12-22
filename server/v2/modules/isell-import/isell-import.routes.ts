import { Router } from "express";
import { blockReadOnlyClientWrites } from "../../middlewares/auth/block-read-only-roles";
import { denyOrgRole, requireAnyOrgRole, requireOrgRole } from "../../middlewares/auth/require-org-role";
import { noResponseLog } from "../../middlewares/no-response-log";
import { validate } from "../../middlewares/validation.middleware";
import { isellImportController as c } from "./isell-import.controller";
import { isellOperatorAliasController as alias } from "./isell-operator-alias.controller";
import { createIsellImportValidator, isellImportIdValidator, previewIsellImportValidator, rememberIsellOperatorValidator, resolveIsellImportValidator } from "./isell-import.validator";

// Mounted at /api/v2/isell-imports behind the staff auth chain. Shop staff only (owner, shop managers, agents): homeworkers,
// referral agents and social media managers are refused. Which imports a caller sees is decided in the service.
const router = Router();
router.use(noResponseLog);
router.use(blockReadOnlyClientWrites);
router.use(requireAnyOrgRole(["org_admin", "branch_manager", "agent"]));
router.use(denyOrgRole(["homeworker"]));

router.post("/", validate(createIsellImportValidator), c.create);
router.get("/", c.list);
// Fixed paths come before "/:id".
router.post("/preview", validate(previewIsellImportValidator), c.preview);
router.get("/availability", c.availability);
// Remembered iSell operators: staff remember a pick (after saving a filled booking), managers list, the owner removes.
router.post("/operator-aliases", validate(rememberIsellOperatorValidator), alias.remember);
router.get("/operator-aliases", requireAnyOrgRole(["org_admin", "branch_manager"]), alias.list);
router.delete("/operator-aliases/:id", requireOrgRole(["org_admin"]), validate(isellImportIdValidator), alias.remove);
router.get("/:id", validate(isellImportIdValidator), c.get);
router.post("/:id/resolve", validate(resolveIsellImportValidator), c.resolve);
router.post("/:id/cancel", validate(isellImportIdValidator), c.cancel);

export default router;
