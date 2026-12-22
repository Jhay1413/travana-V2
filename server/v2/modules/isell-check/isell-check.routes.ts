import { Router, type NextFunction, type Request, type Response } from "express";
import { createRateLimiter } from "../../middlewares/rate-limit.middleware";
import { noResponseLog } from "../../middlewares/no-response-log";
import { requireAgencyToken, requireIntegrationToken } from "../../middlewares/auth/require-integration-token";
import { validate } from "../../middlewares/validation.middleware";
import { INTEGRATION_TOKEN_KIND_ISELL_CHECK, INTEGRATION_TOKEN_KIND_ISELL_PLATFORM } from "@shared/schema";
import { isellCheckController } from "./isell-check.controller";
import { isellMcpController } from "./isell-mcp.controller";
import { checkRefParamsValidator, validateBatchChecks, validateSingleCheck } from "./isell-check.validator";

/** A batch of 200 bookings is a few hundred KB; the app-wide JSON limit (10 MB) is far more than a delivery needs. */
export const ISELL_MAX_BODY_BYTES = 2 * 1024 * 1024;

export function limitIsellBody(req: Request, res: Response, next: NextFunction): void {
  const raw = req.rawBody;
  if (Buffer.isBuffer(raw) && raw.length > ISELL_MAX_BODY_BYTES) {
    res.status(413).json({ success: false, message: "Request body too large" });
    return;
  }
  next();
}

/** Per-IP, before the token is even looked at (stops token guessing). */
export const isellIpLimiter = createRateLimiter({ max: 120, windowMs: 60_000, message: "Too many requests — slow down." });
/** Per agency token, after authentication (one noisy token cannot starve the others). */
export const isellTokenLimiter = createRateLimiter({
  max: 60,
  windowMs: 60_000,
  message: "Too many requests — slow down.",
  // Agency tokens only: the platform token serves every agency and has its own, larger limit below.
  keyFn: (req) => (req.integrationToken && req.integrationToken.kind !== "isell_platform" ? req.integrationToken.id : null),
});
/** The platform Grok Bot works for all agencies at once: 300 calls a minute for its one token (other tokens are untouched). */
export const isellPlatformTokenLimiter = createRateLimiter({
  max: 300,
  windowMs: 60_000,
  message: "Too many requests — slow down.",
  keyFn: (req) => (req.integrationToken?.kind === "isell_platform" ? req.integrationToken.id : null),
});

// PUBLIC (no session): the agency's Grok Bot authenticates with a Bearer token. Mounted OUTSIDE the staff auth chain.
const router = Router();

// Replies carry booking figures and Grok's own text: the request logger must not print them.
router.use(noResponseLog);
router.use(isellIpLimiter);
// Two kinds of token reach this router: an agency's own Grok Bot, and the ONE platform Grok Bot. The REST endpoints below
// are agency-only (requireAgencyToken); the MCP connector offers the tools of whichever kind authenticated.
router.use(requireIntegrationToken([INTEGRATION_TOKEN_KIND_ISELL_CHECK, INTEGRATION_TOKEN_KIND_ISELL_PLATFORM]));
router.use(isellTokenLimiter);
router.use(isellPlatformTokenLimiter);
router.use(limitIsellBody);

router.get("/pending-checks", requireAgencyToken, isellCheckController.pending);
// Declared before /checks/:ref so "batch" is never read as a HAY ref (it is a POST path, but keep the order obvious).
router.post("/checks/batch", requireAgencyToken, validateBatchChecks, isellCheckController.batch);
router.post("/checks", requireAgencyToken, validateSingleCheck, isellCheckController.submit);
router.get("/checks/:ref", requireAgencyToken, validate(checkRefParamsValidator), isellCheckController.readBack);

// MCP connector (Streamable HTTP, stateless): POST only; GET / DELETE answer 405 (no stream, no session).
router.post("/mcp", isellMcpController.handle);
router.get("/mcp", isellMcpController.notAllowed);
router.delete("/mcp", isellMcpController.notAllowed);

export default router;
