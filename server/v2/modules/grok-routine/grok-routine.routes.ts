import { Router } from "express";
import { createRateLimiter } from "../../middlewares/rate-limit.middleware";
import { noResponseLog } from "../../middlewares/no-response-log";
import { requireOrgRole } from "../../middlewares/auth/require-org-role";
import { validate } from "../../middlewares/validation.middleware";
import { grokRoutineController as c } from "./grok-routine.controller";
import { saveGrokRoutineValidator } from "./grok-routine.validator";

/** The test makes the server call out to a URL the owner typed: keep it to a few a minute per person/address. */
export const grokRoutineTestLimiter = createRateLimiter({ max: 5, windowMs: 60_000, message: "Too many tests. Try again in a minute." });

const router = Router();

// Only the agency owner (org_admin; a Super Admin inside an agency carries it too) sets up the Grok routine.
router.use(requireOrgRole(["org_admin"]));
// Replies describe the webhook (a masked address, last status): keep them out of the request log.
router.use(noResponseLog);

router.get("/", c.get);
router.put("/", validate(saveGrokRoutineValidator), c.save);
router.post("/test", grokRoutineTestLimiter, c.test);

export default router;
