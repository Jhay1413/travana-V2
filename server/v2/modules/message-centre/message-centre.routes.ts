import { Router } from "express";
import { messageCentreController } from "./message-centre.controller";
import { messageCentrePageGuard } from "./message-centre.roles";

const router = Router();

// Managers only, never homeworkers; applies to every route below.
router.use(...messageCentrePageGuard);

router.get("/overview", messageCentreController.overview);

export default router;
