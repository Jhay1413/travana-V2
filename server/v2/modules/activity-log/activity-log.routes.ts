import { Router } from "express";
import { activityLogController } from "./activity-log.controller";
import { requireOrgRole } from "../../middlewares/auth/require-org-role";
import { validate } from "../../middlewares/validation.middleware";
import { listActivityValidator, optionsActivityValidator } from "./activity-log.validator";

const router = Router();

// Agency owners read their own agency; platform admins read every agency. Everyone else (branch managers, agents) gets 403.
router.use(requireOrgRole(["org_admin", "platform_admin"]));

router.get("/", validate(listActivityValidator), activityLogController.list);
router.get("/options", validate(optionsActivityValidator), activityLogController.options);

export default router;
