import { Router } from "express";
import { validate } from "../../middlewares/validation.middleware";
import { messageCentrePageGuard } from "../message-centre/message-centre.roles";
import { quoteMessageController } from "./quote-message.controller";
import { renderQuoteMessageValidator, saveQuoteMessageValidator, testQuoteMessageValidator } from "./quote-message.validator";

const router = Router();

// Mounted behind auth + noHomeworker. Settings and the test send are for managers (page roles); /render serves the
// Share dialog, so any non-homeworker staff may call it (the service still checks they can work that quote).
router.get("/render", validate(renderQuoteMessageValidator), quoteMessageController.render);

router.get("/", ...messageCentrePageGuard, quoteMessageController.get);
router.put("/", ...messageCentrePageGuard, validate(saveQuoteMessageValidator), quoteMessageController.save);
router.post("/test", ...messageCentrePageGuard, validate(testQuoteMessageValidator), quoteMessageController.test);

export default router;
