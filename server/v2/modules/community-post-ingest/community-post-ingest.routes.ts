import { Router, type Request, type Response, type NextFunction } from "express";
import { createRateLimiter } from "../../middlewares/rate-limit.middleware";
import { requireIngestSignature } from "../../middlewares/auth/require-ingest-signature";
import { validate } from "../../middlewares/validation.middleware";
import { communityPostIngestController } from "./community-post-ingest.controller";
import { batchCommunityPostSchema, upsertCommunityPostSchema, withdrawCommunityPostSchema } from "./community-post-ingest.validator";

/** The app-wide JSON limit is 10 MB (and captures rawBody for the signature); a delivery here is never close to that. */
export const INGEST_MAX_BODY_BYTES = 1024 * 1024;

export function limitIngestBody(req: Request, res: Response, next: NextFunction): void {
  const raw = req.rawBody;
  if (Buffer.isBuffer(raw) && raw.length > INGEST_MAX_BODY_BYTES) {
    res.status(413).json({ success: false, message: "Request body too large" });
    return;
  }
  next();
}

// PUBLIC (no session): the scraper signs every request, the signature is the auth. Mounted OUTSIDE the staff auth chain.
const router = Router();

router.use(createRateLimiter({ max: 120, windowMs: 60_000, message: "Too many requests — slow down." }));
router.use(requireIngestSignature);
router.use(limitIngestBody);

router.post("/batch", validate(batchCommunityPostSchema), communityPostIngestController.batch);
router.put("/:externalId", validate(upsertCommunityPostSchema), communityPostIngestController.upsert);
router.delete("/:externalId", validate(withdrawCommunityPostSchema), communityPostIngestController.withdraw);

export default router;
