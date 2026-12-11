import { Router } from "express";
import { tripExplorerController } from "./trip-explorer.controller";
import { validate } from "../../middlewares/validation.middleware";
import { requireOrgRole } from "../../middlewares/auth/require-org-role";
import { blockReadOnlyClientWrites } from "../../middlewares/auth/block-read-only-roles";
import { createViewValidator, exportBodyValidator, reassignValidator, tripQueryValidator, viewIdValidator } from "./trip-explorer.validator";

const router = Router();

// Same staff as the old Opportunities page (referral agents are refused at the mount). Read-only roles can read, not write.
router.use(blockReadOnlyClientWrites);

router.get("/items", validate(tripQueryValidator), tripExplorerController.getItems);
router.get("/summary", validate(tripQueryValidator), tripExplorerController.getSummary);
router.get("/board", validate(tripQueryValidator), tripExplorerController.getBoard);
router.get("/calendar", validate(tripQueryValidator), tripExplorerController.getCalendar);
router.get("/options", tripExplorerController.getOptions);
router.get("/export", validate(tripQueryValidator), tripExplorerController.exportCsv);
// The same CSV with the options in the body: used whenever rows are ticked so a long selection never hits a URL limit.
router.post("/export", validate(exportBodyValidator), tripExplorerController.exportCsvPost);

router.get("/views", tripExplorerController.listViews);
router.post("/views", validate(createViewValidator), tripExplorerController.createView);
router.delete("/views/:id", validate(viewIdValidator), tripExplorerController.deleteView);

router.post(
  "/reassign",
  requireOrgRole(["org_admin", "branch_manager", "platform_admin"]),
  validate(reassignValidator),
  tripExplorerController.reassign,
);

export default router;
