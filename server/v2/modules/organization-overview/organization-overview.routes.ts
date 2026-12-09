import { Router } from "express";
import { organizationOverviewController } from "./organization-overview.controller";
import { requireOrgRole } from "../../middlewares/auth/require-org-role";
import { validate } from "../../middlewares/validation.middleware";
import {
  getStatsValidator,
  getPerformanceValidator,
} from "./organization-overview.validator";
import { organizationOverviewTeamController as team } from "./organization-overview-team.controller";
import {
  headlineValidator,
  profitTrendValidator,
  teamActivityValidator,
  teamSalesExportValidator,
  teamSalesValidator,
} from "./organization-overview-team.validator";

// platform_admin passes requireOrgRole, but the service fails closed (403) without an org context.
const router = Router();

router.get(
  "/stats",
  requireOrgRole(["org_admin", "platform_admin"]),
  validate(getStatsValidator),
  organizationOverviewController.getStats,
);

router.get(
  "/agents-performance",
  requireOrgRole(["org_admin", "platform_admin"]),
  validate(getPerformanceValidator),
  organizationOverviewController.getAgentsPerformance,
);

router.get(
  "/branches-performance",
  requireOrgRole(["org_admin", "platform_admin"]),
  validate(getPerformanceValidator),
  organizationOverviewController.getBranchesPerformance,
);

router.get(
  "/headline",
  requireOrgRole(["org_admin", "platform_admin"]),
  validate(headlineValidator),
  team.getHeadline,
);

router.get(
  "/team-sales",
  requireOrgRole(["org_admin", "platform_admin"]),
  validate(teamSalesValidator),
  team.getTeamSales,
);

router.get(
  "/team-sales/export",
  requireOrgRole(["org_admin", "platform_admin"]),
  validate(teamSalesExportValidator),
  team.exportTeamSales,
);

router.get(
  "/profit-trend",
  requireOrgRole(["org_admin", "platform_admin"]),
  validate(profitTrendValidator),
  team.getProfitTrend,
);

router.get(
  "/team-activity",
  requireOrgRole(["org_admin", "platform_admin"]),
  validate(teamActivityValidator),
  team.getTeamActivity,
);

export default router;
