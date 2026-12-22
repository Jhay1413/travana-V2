import { Router } from "express";
import { createRateLimiter } from "../../middlewares/rate-limit.middleware";
import { noResponseLog } from "../../middlewares/no-response-log";
import { isAuthenticated, requirePlatformAdmin } from "../../middlewares/auth";
import { validate } from "../../middlewares/validation.middleware";
import { saveGrokRoutineValidator } from "../grok-routine/grok-routine.validator";
import { isellPlatformController as c } from "./isell-platform.controller";
import { createPlatformTokenValidator, platformTokenIdValidator } from "./isell-platform.validator";

/** The test makes the server call out to a URL a person typed: a few a minute is plenty. */
export const platformRoutineTestLimiter = createRateLimiter({ max: 5, windowMs: 60_000, message: "Too many tests. Try again in a minute." });

// Mounted at /api/v2/platform-admin/isell-platform. Super Admin only (the guards are repeated here, not only on the parent).
const router = Router();
router.use(isAuthenticated);
router.use(requirePlatformAdmin);
// Replies carry a one-time token or describe the webhook: keep them out of the request log.
router.use(noResponseLog);

router.get("/tokens", c.listTokens);
router.post("/tokens", validate(createPlatformTokenValidator), c.createToken);
router.delete("/tokens/:id", validate(platformTokenIdValidator), c.revokeToken);

router.get("/routine", c.getRoutine);
router.put("/routine", validate(saveGrokRoutineValidator), c.saveRoutine);
router.post("/routine/test", platformRoutineTestLimiter, c.testRoutine);

export default router;
