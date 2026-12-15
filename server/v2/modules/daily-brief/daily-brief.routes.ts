import { Router } from "express";
import { requireOrgRole } from "../../middlewares/auth/require-org-role";
import { validate } from "../../middlewares/validation.middleware";
import { dailyBriefController } from "./daily-brief.controller";
import { getBriefValidator, tickPointValidator } from "./daily-brief.validator";

// Org admins only; a platform admin passes the role check but the service fails closed (403) without an agency.
const router = Router();

router.get("/", requireOrgRole(["org_admin", "platform_admin"]), validate(getBriefValidator), dailyBriefController.getBrief);

router.put(
  "/meeting/:pointKey",
  requireOrgRole(["org_admin", "platform_admin"]),
  validate(tickPointValidator),
  dailyBriefController.tickPoint,
);

export default router;
