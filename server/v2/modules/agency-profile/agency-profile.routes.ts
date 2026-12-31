import { Router, type NextFunction, type Request, type Response } from "express";
import multer from "multer";
import { isAuthenticated } from "../../middlewares/auth";
import { requireOrgRole } from "../../middlewares/auth/require-org-role";
import { orgBranchScope } from "../../middlewares/org-branch-scope";
import { validate } from "../../middlewares/validation.middleware";
import { AppError } from "../../utils/error-handler";
import { agencyProfileController } from "./agency-profile.controller";
import { deleteStagedImageSchema, updateAgencyProfileSchema, uploadAgencyImageSchema } from "./agency-profile.validator";

const router = Router();

const adminOnly = requireOrgRole(["org_admin", "platform_admin"]);

// The type is checked by the service from the file's own bytes; multer only limits size and count.
// multer refuses a file that reaches the limit, so it is one byte over 5 MB.
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 5 * 1024 * 1024 + 1, files: 1 } });

function acceptImage(req: Request, res: Response, next: NextFunction): void {
  upload.single("file")(req, res, (err: unknown) => {
    if (!err) return next();
    if (err instanceof multer.MulterError && err.code === "LIMIT_FILE_SIZE") {
      return next(new AppError("That file is over 5 MB. Try a smaller one.", 413));
    }
    if (err instanceof multer.MulterError) return next(new AppError('Send one image in the "file" field', 400));
    return next(err);
  });
}

router.get("/",   isAuthenticated, orgBranchScope, adminOnly, agencyProfileController.get);
router.patch("/", isAuthenticated, orgBranchScope, adminOnly, validate(updateAgencyProfileSchema), agencyProfileController.update);
router.post("/images/:slot", isAuthenticated, orgBranchScope, adminOnly, validate(uploadAgencyImageSchema), acceptImage, agencyProfileController.uploadImage);
router.delete("/images/staged", isAuthenticated, orgBranchScope, adminOnly, validate(deleteStagedImageSchema), agencyProfileController.deleteStagedImage);

export default router;
