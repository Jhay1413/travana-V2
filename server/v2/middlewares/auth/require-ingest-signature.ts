import crypto from "node:crypto";
import type { Request, Response, NextFunction } from "express";

/** How far the sender's clock may be from ours before a delivery is refused (replay window). */
export const INGEST_MAX_SKEW_SECONDS = 300;

export const INGEST_SECRET_ENV = "COMMUNITY_INGEST_SECRET";

/**
 * Signed string (the provisional contract with the scraper):
 *
 *   `${timestamp}.${METHOD}.${originalUrl}.${rawBody}`
 *
 * - timestamp: unix seconds, the X-Travana-Timestamp header value, verbatim.
 * - METHOD: the HTTP method in upper case ("PUT", "DELETE", "POST").
 * - originalUrl: exactly the request target the client sends, path and query string included, starting with
 *   "/api/v2/ingest/community-posts/..." (e.g. "/api/v2/ingest/community-posts/abc-1"). No scheme or host.
 * - rawBody: the request body bytes as sent ("" for a DELETE).
 * Signature header: X-Travana-Signature = "sha256=" + LOWER-CASE hex HMAC-SHA256(secret, signed string).
 * Binding the method and path means a captured signature cannot be replayed against another route, and an exact replay
 * is refused too (see the seen-signature set below).
 */
export function buildIngestSigningString(timestamp: string, method: string, originalUrl: string, rawBody: Buffer): Buffer {
  return Buffer.concat([Buffer.from(`${timestamp}.${method.toUpperCase()}.${originalUrl}.`, "utf8"), rawBody]);
}

/** Signatures accepted in the last window -> when they may be forgotten. In memory (single process, like the rate limiter). */
const seenSignatures = new Map<string, number>();
const MAX_SEEN = 20_000;

/** Test hook: forgets every signature seen so far. */
export function resetIngestReplayCache(): void {
  seenSignatures.clear();
}

/** True when this signature was already accepted inside its window; otherwise remembers it (for the window) and returns false. */
function isReplay(signature: string, nowMs: number): boolean {
  if (seenSignatures.size > MAX_SEEN / 2) {
    for (const [key, expires] of seenSignatures) if (expires <= nowMs) seenSignatures.delete(key);
    // Still full of live entries: refuse to grow without bound (the scraper simply retries after the window).
    if (seenSignatures.size >= MAX_SEEN) return true;
  }
  const expires = seenSignatures.get(signature);
  if (expires !== undefined && expires > nowMs) return true;
  // A timestamp can be up to the skew in the future, so a signature stays valid for twice the window: remember it that long.
  seenSignatures.set(signature, nowMs + 2 * INGEST_MAX_SKEW_SECONDS * 1000);
  return false;
}

/**
 * True when `signature` is "sha256=<lower-case hex HMAC-SHA256(secret, signed string)>" and the timestamp (unix seconds)
 * is within the skew window. Constant-time comparison; never says which part failed. Does NOT record the signature.
 */
export function isValidIngestSignature(
  secret: string,
  method: string,
  originalUrl: string,
  rawBody: Buffer,
  timestamp: string | undefined,
  signature: string | undefined,
  nowMs: number = Date.now(),
): boolean {
  if (!timestamp || !signature || !signature.startsWith("sha256=")) return false;
  if (!/^\d{1,13}$/.test(timestamp)) return false;
  const skew = Math.abs(Math.floor(nowMs / 1000) - Number(timestamp));
  if (skew > INGEST_MAX_SKEW_SECONDS) return false;

  const expected = Buffer.from(`sha256=${crypto.createHmac("sha256", secret).update(buildIngestSigningString(timestamp, method, originalUrl, rawBody)).digest("hex")}`);
  const given = Buffer.from(signature);
  return expected.length === given.length && crypto.timingSafeEqual(expected, given);
}

/**
 * Guards the community-post ingest API (no session: the scraper signs each request).
 * Headers: X-Travana-Timestamp (unix seconds) and X-Travana-Signature (see buildIngestSigningString).
 * With no COMMUNITY_INGEST_SECRET configured every request is refused (503); a bad, stale or repeated signature is a generic 401.
 * The signature covers the raw body bytes captured by express.json (req.rawBody); a DELETE has an empty body.
 */
export function requireIngestSignature(req: Request, res: Response, next: NextFunction): void {
  const secret = process.env[INGEST_SECRET_ENV];
  if (!secret) {
    res.status(503).json({ success: false, message: "Ingest is not configured" });
    return;
  }
  const raw = req.rawBody;
  const rawBody = Buffer.isBuffer(raw) ? raw : Buffer.alloc(0);
  const signature = req.header("X-Travana-Signature");
  const ok = isValidIngestSignature(secret, req.method, req.originalUrl, rawBody, req.header("X-Travana-Timestamp"), signature);
  if (!ok || !signature || isReplay(signature, Date.now())) {
    res.status(401).json({ success: false, message: "Unauthorized" });
    return;
  }
  next();
}
