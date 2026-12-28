import { Router } from "express";
import { validate } from "../../middlewares/validation.middleware";
import { communityPostController } from "./community-post.controller";
import { communityPostIdSchema, listCommunityPostsSchema } from "./community-post.validator";

// Mounted behind the staff auth chain and noHomeworker (same as social posts); adding also needs a general-post role.
const router = Router();

router.get("/", validate(listCommunityPostsSchema), communityPostController.list);
router.get("/:id", validate(communityPostIdSchema), communityPostController.getById);
router.get("/:id/details", validate(communityPostIdSchema), communityPostController.getDetails);
router.post("/:id/add-to-social", validate(communityPostIdSchema), communityPostController.addToSocial);

export default router;
