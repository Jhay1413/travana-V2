import { Router } from "express";
import { noResponseLog } from "../../middlewares/no-response-log";
import { validate } from "../../middlewares/validation.middleware";
import { isellCheckController } from "./isell-check.controller";
import { blockReadOnlyClientWrites } from "../../middlewares/auth/block-read-only-roles";
import { isellCheckOverrideController } from "./isell-check-override.controller";
import { bookingIsellParamsValidator, isellOverrideValidator } from "./isell-check.validator";

// Mounted at /bookings/:bookingId/isell-checks behind the staff auth chain. The service checks the caller can read the
// booking (the same audience as its costings); "Update from iSell" also needs the right to edit it.
const router = Router({ mergeParams: true });

// The reply holds booking figures and Grok's flags: keep it out of the request log.
router.use(noResponseLog);
router.get("/", validate(bookingIsellParamsValidator), isellCheckController.forBooking);
// "Check iSell now": same read access as the GET; the 10-minute limit and the Grok set-up check live in the service.
router.post("/request", validate(bookingIsellParamsValidator), isellCheckController.requestCheck);

// "Update from iSell": writes to the booking, so read-only roles are refused and the service needs write access.
router.post("/override", blockReadOnlyClientWrites, validate(isellOverrideValidator), isellCheckOverrideController.apply);

export default router;
