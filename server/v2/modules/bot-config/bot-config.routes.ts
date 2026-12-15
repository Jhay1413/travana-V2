import { Router } from "express";
import { validate } from "../../middlewares/validation.middleware";
import { refuseAllRoles, requireOrgRole } from "../../middlewares/auth/require-org-role";
import { botConfigController as c } from "./bot-config.controller";
import { updateBotConfigValidator, enableBotValidator, setModeValidator } from "./bot-config.validator";

const router = Router();

// The AI Assistant (persona, rules, auto-reply switch and mode) is managed by the Super Admin per agency, through
// /api/v2/platform-admin/organizations/:id/bot-config. These agency-side write routes are refused for EVERY caller:
// an impersonating Super Admin carries the org_admin role, and a non-impersonating one has no agency (orgId '').
const moved = refuseAllRoles("The AI Assistant is managed by the Super Admin");
// Agency owners keep only what the Integrations "Real-time messages" card needs.
const agencyOwner = requireOrgRole(["org_admin", "platform_admin"]);

router.get("/", agencyOwner, c.get); // status only: the persona/rules are not returned
router.put("/", moved, validate(updateBotConfigValidator), c.update);
router.post("/enable", moved, validate(enableBotValidator), c.enable);
router.post("/disable", moved, c.disable);
// The webhook switch, separate from the bot: connected + AI off = live inbox
// updates with no automated replies.
router.post("/webhook", agencyOwner, c.connectWebhook);
router.delete("/webhook", agencyOwner, c.disconnectWebhook);
router.put("/mode", moved, validate(setModeValidator), c.setMode);

export default router;
