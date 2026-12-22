import { Router } from "express";
import { requireOrgRole } from "../../middlewares/auth/require-org-role";
import { noResponseLog } from "../../middlewares/no-response-log";
import { validate } from "../../middlewares/validation.middleware";
import { integrationTokenController as c } from "./integration-token.controller";
import { createIntegrationTokenValidator, revokeIntegrationTokenValidator } from "./integration-token.validator";

const router = Router();

// Only the agency owner (org_admin; a Super Admin inside an agency carries it too) manages integration tokens.
router.use(requireOrgRole(["org_admin"]));

router.get("/", c.list);
// noResponseLog: the reply carries the full token, which the request log must never print.
router.post("/", noResponseLog, validate(createIntegrationTokenValidator), c.create);
router.delete("/:id", validate(revokeIntegrationTokenValidator), c.revoke);

export default router;
