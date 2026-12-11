import { Router } from "express";
import { validate } from "../../middlewares/validation.middleware";
import { messageCentrePageGuard } from "../message-centre/message-centre.roles";
import { autoMessagesController as c } from "./auto-messages.controller";
import { keyParamsValidator, quietHoursValidator, switchValidator, updateAutoMessageValidator } from "./auto-messages.validator";

const router = Router();

// Managers only, never homeworkers; applies to every route below.
router.use(...messageCentrePageGuard);

router.get("/", c.list);
// Before the /:key routes, so "quiet-hours" is never read as a message key.
router.put("/quiet-hours", validate(quietHoursValidator), c.setQuietHours);
router.put("/:key/switch", validate(switchValidator), c.setSwitch);
router.get("/:key/upcoming", validate(keyParamsValidator), c.upcoming);
router.post("/:key/test", validate(keyParamsValidator), c.test);
router.put("/:key", validate(updateAutoMessageValidator), c.update);

export default router;
