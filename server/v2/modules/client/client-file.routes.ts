import { Router, type NextFunction, type Request, type Response } from "express";
import multer from "multer";
import { isAuthenticated } from "../../middlewares/auth";
import { asyncHandler } from "../../utils/async-handler";
import { blockReadOnlyClientRoles } from "../../middlewares/auth/block-read-only-roles";
import { validate } from "../../middlewares/validation.middleware";
import { AppError } from "../../utils/error-handler";
import { clientFileController } from "./client-file.controller";
import { bookingUploadValidator, updateFileValidator } from "./client-file.validator";

const ALLOWED_MIME_TYPES = [
  "image/jpeg", "image/png", "image/gif", "image/webp",
  "application/pdf",
  "application/msword", "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  "application/vnd.ms-excel", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  "text/plain", "text/csv", "application/json",
];

const upload = multer({
  storage: multer.memoryStorage(),
  fileFilter: (_req, file, cb) => {
    if (ALLOWED_MIME_TYPES.includes(file.mimetype)) {
      cb(null, true);
    } else {
      cb(new Error("File type not allowed"));
    }
  },
  limits: { fileSize: 10 * 1024 * 1024 },
});

// Booking documents: up to 10 PDFs or pictures at once, 10 MB each. The type is checked by the service (type, extension
// and the real bytes) so one bad file is named in the answer; multer only enforces the size and count here.
const bookingUpload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 10 * 1024 * 1024, files: 10 } });

function acceptBookingFiles(req: Request, res: Response, next: NextFunction): void {
  bookingUpload.array("files", 10)(req, res, (err: unknown) => {
    if (!err) return next();
    if (err instanceof multer.MulterError && err.code === "LIMIT_FILE_SIZE") return next(new AppError("A file is larger than 10 MB", 413));
    if (err instanceof multer.MulterError) return next(new AppError("Send up to 10 files in the \"files\" field", 400));
    return next(err);
  });
}

const router = Router();
router.use(isAuthenticated);

router.get("/client/:clientId", asyncHandler(clientFileController.list));
router.post("/client/:clientId", blockReadOnlyClientRoles, upload.single("file"), asyncHandler(clientFileController.upload));
router.post(
  "/client/:clientId/booking/:bookingId",
  blockReadOnlyClientRoles,
  validate(bookingUploadValidator),
  acceptBookingFiles,
  asyncHandler(clientFileController.uploadToBooking),
);
router.patch("/:id", blockReadOnlyClientRoles, validate(updateFileValidator), asyncHandler(clientFileController.update));
router.get("/:id/download", asyncHandler(clientFileController.download));
router.delete("/:id", blockReadOnlyClientRoles, asyncHandler(clientFileController.remove));

export default router;
