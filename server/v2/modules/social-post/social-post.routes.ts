import { Router } from "express";
import multer from "multer";
import { socialPostController } from "./social-post.controller";
import { validate } from "../../middlewares/validation.middleware";
import {
  createGeneralPostSchema,
  deleteGeneralPostSchema,
  generalPostIdSchema,
  generalPostStatusCountsSchema,
  listGeneralPostsSchema,
  presignGeneralPostImagesSchema,
  scheduleMediaSchema,
  updateSocialPostSchema,
} from "./social-post.validator";

const router = Router();

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 20 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    const allowed = ["image/jpeg", "image/png", "image/gif", "image/webp", "video/mp4"];
    if (allowed.includes(file.mimetype)) {
      cb(null, true);
    } else {
      cb(new Error(`Unsupported file type: ${file.mimetype}`));
    }
  },
});

// General posts (no quote). Registered before any "/:id" route so "general" is never read as an id.
router.post("/", validate(createGeneralPostSchema), socialPostController.createGeneralPost);
router.get("/general", validate(listGeneralPostsSchema), socialPostController.listGeneralPosts);
router.get("/general/status-counts", validate(generalPostStatusCountsSchema), socialPostController.getGeneralPostStatusCounts);
router.get("/general/:id", validate(generalPostIdSchema), socialPostController.getGeneralPost);
router.post("/general/uploads/presign", validate(presignGeneralPostImagesSchema), socialPostController.presignGeneralPostImages);

router.post("/generate", socialPostController.generatePost);
router.get("/quote/:quoteId/images", socialPostController.getQuoteImages);
router.get("/quote/:quoteId", socialPostController.getByQuoteId);
router.patch("/:id", validate(updateSocialPostSchema), socialPostController.update);

router.delete("/:id", validate(deleteGeneralPostSchema), socialPostController.deleteGeneralPost);

router.post("/media/upload", upload.array("files", 10), socialPostController.uploadMedia);
router.post("/:id/schedule", upload.array("files", 10), validate(scheduleMediaSchema), socialPostController.schedulePost);
router.put("/:id/reschedule", upload.array("files", 10), validate(scheduleMediaSchema), socialPostController.reschedulePost);
router.delete("/:id/schedule", socialPostController.deleteScheduledPost);
router.get("/:id/media", socialPostController.getPostMedia);

export default router;
