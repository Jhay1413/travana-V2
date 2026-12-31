import { Router } from "express";
import multer from "multer";
import { quoteController } from "./quote.controller";
import { quoteImageController } from "./quote-image.controller";
import { validate } from "../../middlewares/validation.middleware";
import { freeQuotesQueryValidator, freeQuoteStatusCountsValidator, freeQuoteIdValidator, addImagesValidator, reorderImagesValidator, presignQuoteImagesValidator, recentEngagementQueryValidator, setAcceptedValidator, detachQuoteTagValidator } from "./quote.validator";
import { addFlightValidator, updateFlightValidator, addAccommodationValidator, updateAccommodationValidator, addTransferValidator, addPassengerValidator } from "./quote-child.validator";
import { requireOrgRole } from "../../middlewares/auth/require-org-role";
import { blockReadOnlyClientRoles } from "../../middlewares/auth/block-read-only-roles";
import { restrictSocialManagerToFreeQuotes } from "./quote-social-guard.middleware";
import { quotePublicController } from "./quote-public.controller";
import { publicQuoteHeaders } from "../../middlewares/public-quote-headers";

const router = Router();
// social_media_manager may only write social (free) quotes, never deal quotes.
router.use(restrictSocialManagerToFreeQuotes);
const ALLOWED_MIME_TYPES = ["image/jpeg", "image/png", "image/webp", "image/gif"];
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    if (ALLOWED_MIME_TYPES.includes(file.mimetype)) {
      cb(null, true);
    } else {
      cb(new Error(`File type ${file.mimetype} not allowed. Only JPEG, PNG, WebP and GIF are accepted.`));
    }
  },
});

// Direct-to-S3 presigned upload for quote images (Option A, single PUT — same
// pattern as training-upload.service.ts). Registered before the "/:id"-style
// routes below so "/images/presign" is never captured as an :id param.
router.post("/images/presign", validate(presignQuoteImagesValidator), quoteImageController.presignUploads);

router.get("/free", validate(freeQuotesQueryValidator), quoteController.listFreeQuotes);
router.get("/free/status-counts", validate(freeQuoteStatusCountsValidator), quoteController.getFreeQuoteStatusCounts);
router.get("/free/board-facets", validate(freeQuotesQueryValidator), quoteController.getFreeQuoteBoardFacets);
router.get("/free/:id", validate(freeQuoteIdValidator), quoteController.getFreeQuoteCard);
router.get("/engagement/recent", validate(recentEngagementQueryValidator), quoteController.listRecentClientEngagement);
router.get("/", quoteController.listQuotes);
// Staff preview of the public page for a share token: any state, same org/role scope as opening the quote, no view recorded.
router.get("/preview/:token", publicQuoteHeaders, quotePublicController.previewQuote);
router.get("/:id", quoteController.getQuoteById);
router.post("/social-post", upload.array("images", 50), quoteController.createSocialQuote);
router.post("/", upload.array("images", 50), quoteController.createQuote);
router.post("/:id/duplicate", quoteController.duplicateQuote);
router.patch("/:id", upload.array("images", 50), quoteController.updateQuote);
router.patch("/:id/primary", quoteController.setPrimaryQuote);
router.patch("/:id/accepted", blockReadOnlyClientRoles, validate(setAcceptedValidator), quoteController.setAccepted);
router.delete("/:id", quoteController.deleteQuote);

router.post("/:id/flights", validate(addFlightValidator), quoteController.addFlight);
router.patch("/:id/flights/:flightId", validate(updateFlightValidator), quoteController.updateFlight);
router.delete("/:id/flights/:flightId", quoteController.removeFlight);

router.post("/:id/accommodations", validate(addAccommodationValidator), quoteController.addAccommodation);
router.patch("/:id/accommodations/:accommodationId", validate(updateAccommodationValidator), quoteController.updateAccommodation);
router.delete("/:id/accommodations/:accommodationId", quoteController.removeAccommodation);

router.post("/:id/transfers", validate(addTransferValidator), quoteController.addTransfer);
router.delete("/:id/transfers/:transferId", quoteController.removeTransfer);

router.post("/:id/passengers", validate(addPassengerValidator), quoteController.addPassenger);
router.delete("/:id/passengers/:passengerId", quoteController.removePassenger);

router.post("/:quoteId/images/upload", upload.array("images", 50), quoteImageController.uploadImages);
router.post("/:quoteId/images", validate(addImagesValidator), quoteImageController.addImages);
router.get("/:quoteId/images", quoteImageController.getImages);
router.delete("/:quoteId/images/:imageId", quoteImageController.deleteImage);
router.patch("/:quoteId/images/order", validate(reorderImagesValidator), quoteImageController.reorderImages);
router.patch("/:quoteId/images/:imageId/primary", quoteImageController.setPrimaryImage);

router.put("/:id/tags", quoteController.updateQuoteTags);
router.get("/:id/tags", quoteController.getQuoteTags);
router.delete("/:id/tags/:tagId", validate(detachQuoteTagValidator), quoteController.detachQuoteTag);

router.patch("/:id/portal-visibility", quoteController.setPortalVisibility);
router.patch("/:id/featured", quoteController.setFeatured);
router.post("/:id/portal-push", requireOrgRole(["org_admin", "platform_admin"]), quoteController.portalPush);

export default router;
