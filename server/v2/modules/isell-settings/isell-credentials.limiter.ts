import type { Request } from "express";
import { ISELL_READER_LIMITS } from "@shared/isell-check/isell-reader.contract";
import { createRateLimiter } from "../../middlewares/rate-limit.middleware";

/** One bucket per agency, shared by the owner's and the Super Admin's Test login (a lock-out of iSell is per agency). */
export function testLoginKey(req: Request): string | null {
  const id = req.params.id;
  const fromParams = Array.isArray(id) ? id[0] : id;
  return fromParams || req.orgId || null;
}

export const isellTestLoginLimiter = createRateLimiter({
  max: ISELL_READER_LIMITS.testLoginMax,
  windowMs: ISELL_READER_LIMITS.testLoginWindowMinutes * 60_000,
  keyFn: testLoginKey,
  message: "Test login was tried too often. Please wait a few minutes before trying again.",
});
