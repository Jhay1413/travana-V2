import { AppError } from "../../utils/error-handler";

/** How long a billing change waits for another change to the same agency before giving up. */
export const LOCK_WAIT_SECONDS = 10;

/**
 * Postgres answers 55P03 (lock_not_available) when the wait for the agency's billing lock runs out. It becomes a 409 the
 * owner can retry; for a webhook the same error ends in a 5xx (the event is recorded as failed), so Stripe redelivers and
 * the claim stays reclaimable. Anything else passes through unchanged.
 */
export function mapLockTimeout(err: unknown): unknown {
  const direct = (err as { code?: unknown } | null)?.code;
  const wrapped = (err as { cause?: { code?: unknown } } | null)?.cause?.code;
  if (direct === "55P03" || wrapped === "55P03") return new AppError("Another billing change is in progress, try again.", 409, true, "BILLING_BUSY");
  return err;
}
