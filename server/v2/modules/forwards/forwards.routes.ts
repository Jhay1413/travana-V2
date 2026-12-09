import { Router } from "express";
import { forwardsController } from "./forwards.controller";
import { requireOrgRole } from "../../middlewares/auth/require-org-role";
import { validate } from "../../middlewares/validation.middleware";
import { monthParamValidator, upcomingQueryValidator } from "./forwards.validator";

const router = Router();

router.use(requireOrgRole(["org_admin", "platform_admin"]));

router.get("/overview", forwardsController.getOverview);
router.get("/upcoming", validate(upcomingQueryValidator), forwardsController.getUpcoming);
router.get("/months/:month/bookings", validate(monthParamValidator), forwardsController.getMonthBookings);
router.get("/export", forwardsController.exportCsv);

export default router;
