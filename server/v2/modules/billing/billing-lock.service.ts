import type { BillingStatusLight } from "@shared/billing/billing-lock.contract";
import type { BillingStatus } from "@shared/billing/billing-account.contract";
import { billingRepository, type BillingLockState } from "./billing.repository";

/** How long one agency's lock answer is reused. Short, so a payment (or a failure) shows within seconds on any instance. */
export const BILLING_LOCK_TTL_MS = 15_000;
/** Safety cap: more distinct agencies than this in the window just empties the cache. */
const MAX_ENTRIES = 5_000;

export interface ActiveBillingLock {
  status: BillingStatus;
  /** ISO date a paused plan restarts; null otherwise. */
  pausedUntil: string | null;
}

interface Entry {
  lock: ActiveBillingLock | null;
  expiresAt: number;
}

const cache = new Map<string, Entry>();

/** A failing lookup is logged at most this often per process. */
export const LOOKUP_ERROR_LOG_INTERVAL_MS = 60_000;
let lastErrorLogAt = Number.NEGATIVE_INFINITY;

function logLookupFailure(err: unknown, now: number): void {
  if (now - lastErrorLogAt < LOOKUP_ERROR_LOG_INTERVAL_MS) return;
  lastErrorLogAt = now;
  console.error("[billing-lock] lookup failed, treating the agency as not locked:", err instanceof Error ? err.message : err);
}

/** Only a Stripe-managed agency can be locked; a manual-mode agency is never touched by billing. */
function toLock(state: BillingLockState | null): ActiveBillingLock | null {
  if (!state || state.billingMode !== "stripe" || state.lockedAt === null) return null;
  return { status: state.status, pausedUntil: state.status === "paused" && state.pauseResumesAt ? state.pauseResumesAt.toISOString() : null };
}

export const billingLockService = {
  /**
   * The agency's active lock, or null. Runs on every staff request of every agency, so it is one indexed read per agency
   * per BILLING_LOCK_TTL_MS (cached in memory, including "not locked"). Anything that changes the lock calls invalidate()
   * after it commits; other server instances catch up when their entry expires.
   */
  async getLock(orgId: string, now: number = Date.now()): Promise<ActiveBillingLock | null> {
    const hit = cache.get(orgId);
    if (hit && hit.expiresAt > now) return hit.lock;
    let lock: ActiveBillingLock | null;
    try {
      lock = toLock(await billingRepository.findLockState(orgId));
    } catch (err) {
      // Fail open, and remember it for one TTL like any other answer: with the table missing (not migrated yet) or the
      // database struggling, every request would otherwise repeat the failing query and the log line.
      logLookupFailure(err, now);
      lock = null;
    }
    if (cache.size >= MAX_ENTRIES) cache.clear();
    cache.set(orgId, { lock, expiresAt: now + BILLING_LOCK_TTL_MS });
    return lock;
  },

  /** Forget the cached answer for one agency (call after the change has committed). */
  invalidate(orgId: string): void {
    cache.delete(orgId);
  },

  clearCache(): void {
    cache.clear();
    lastErrorLogAt = Number.NEGATIVE_INFINITY;
  },

  /**
   * The app banner's and the lock screen's read: database only, never Stripe. `locked` comes from the SAME cached answer
   * the access gate uses (getLock), never straight from the database: if the two could disagree, a client that sees
   * "not locked" here would drop the lock screen, get a 403 from the gate and flip back, over and over.
   * An agency with no account row yet is manual and fine.
   */
  async getStatus(orgId: string): Promise<BillingStatusLight> {
    const [state, lock] = await Promise.all([billingRepository.findLockState(orgId), billingLockService.getLock(orgId)]);
    if (!state) return { billingMode: "manual", status: "none", locked: lock !== null, pausedUntil: null };
    return {
      billingMode: state.billingMode,
      status: state.status,
      locked: lock !== null,
      pausedUntil: state.status === "paused" && state.pauseResumesAt ? state.pauseResumesAt.toISOString() : null,
    };
  },
};
