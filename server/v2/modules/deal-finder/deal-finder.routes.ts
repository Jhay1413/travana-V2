import { Router, type Request } from "express";
import { createRateLimiter } from "../../middlewares/rate-limit.middleware";
import { validate } from "../../middlewares/validation.middleware";
import { getUserId } from "../../utils/get-user-id";
import { importPageValidator } from "../scraper/scraper.validator";
import { mapToIdsValidator } from "../json-mapper/json-mapper.validator";
import { dealFinderController } from "./deal-finder.controller";
import {
  dealFinderIdValidator,
  dealFinderListValidator,
  dealFinderPostBodyValidator,
  dealFinderPresignValidator,
  dealFinderUpdateValidator,
} from "./deal-finder.validator";

// Mounted behind isAuthenticated + requireDealFinder (see v2/routes/index.ts). Fixed paths come before "/:id".
const router = Router();

const HOUR_MS = 60 * 60 * 1000;
const byUser = (prefix: string) => (req: Request) => {
  const userId = getUserId(req);
  return userId ? `${prefix}:${userId}` : null;
};

// Travana pays for the AI behind an import, so each Deal finder is capped (about 60 an hour).
export const dealFinderImportLimiter = createRateLimiter({
  max: 60,
  windowMs: HOUR_MS,
  message: "You have reached the import limit for this hour. Please try again later.",
  keyFn: byUser("deal-finder-import"),
});
// The mapper writes to the shared catalogues, and presigning hands out upload URLs: both capped per user as well.
export const dealFinderMapLimiter = createRateLimiter({
  max: 60,
  windowMs: HOUR_MS,
  message: "You have reached the limit for this hour. Please try again later.",
  keyFn: byUser("deal-finder-map"),
});
export const dealFinderPresignLimiter = createRateLimiter({
  max: 60,
  windowMs: HOUR_MS,
  message: "You have reached the upload limit for this hour. Please try again later.",
  keyFn: byUser("deal-finder-presign"),
});
// Create and edit share one bucket (about 60 saves an hour).
export const dealFinderSaveLimiter = createRateLimiter({
  max: 60,
  windowMs: HOUR_MS,
  message: "You have reached the save limit for this hour. Please try again later.",
  keyFn: byUser("deal-finder-save"),
});

router.get("/airports", dealFinderController.airports);
router.get("/tour-operators", dealFinderController.tourOperators);
router.get("/supplier-scrapers", dealFinderController.supplierScrapers);
router.post("/images/presign", dealFinderPresignLimiter, validate(dealFinderPresignValidator), dealFinderController.presign);
router.post("/import-page", dealFinderImportLimiter, validate(importPageValidator), dealFinderController.importPage);
router.post("/map-to-ids", dealFinderMapLimiter, validate(mapToIdsValidator), dealFinderController.mapToIds);

router.get("/posts", validate(dealFinderListValidator), dealFinderController.list);
router.post("/posts", dealFinderSaveLimiter, validate(dealFinderPostBodyValidator), dealFinderController.create);
router.get("/posts/:id", validate(dealFinderIdValidator), dealFinderController.getById);
router.put("/posts/:id", dealFinderSaveLimiter, validate(dealFinderUpdateValidator), dealFinderController.update);
router.delete("/posts/:id", validate(dealFinderIdValidator), dealFinderController.remove);

export default router;
