import { Router } from "express";
import { usageController } from "./usage.controller";
import { validate } from "../../middlewares/validation.middleware";
import { requireOrgRole } from "../../middlewares/auth/require-org-role";
import { refuseWhileImpersonating } from "../billing/billing-write-guard";
import { usageAlertSettingsSchema, usageHistoryQuerySchema, usageMonthSchema, usageMonthsSchema } from "./usage.validator";

// Mounted at /api/v2/usage behind the normal auth chain. Owner only (every org_admin counts as the owner). A Super
// Admin signed in as the agency can read, but not change the agency's email switches.
const router = Router();

router.use(requireOrgRole(["org_admin"]));

router.get("/summary", usageController.getSummary);
router.get("/history", validate(usageHistoryQuerySchema), usageController.getHistory);

router.get("/month", validate(usageMonthSchema), usageController.getMonth);
router.get("/months", validate(usageMonthsSchema), usageController.getMonths);
router.get("/plan-fit", usageController.getPlanFit);
router.get("/alert-settings", usageController.getAlertSettings);
router.put("/alert-settings", refuseWhileImpersonating, validate(usageAlertSettingsSchema), usageController.saveAlertSettings);

export default router;
