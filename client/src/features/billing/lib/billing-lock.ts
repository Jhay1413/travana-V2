import { BILLING_LOCKED_CODE, type BillingLockedDetail } from "@shared/billing/billing-lock.contract";
import { formatDayMonth } from "./billing-format";

/** The window event the axios interceptor fires on a 403 BILLING_LOCKED (like "auth:unauthorized"); its detail is the lock. */
export const BILLING_LOCKED_EVENT = "billing:locked";

/** Where the owner goes to pay, resume or choose a plan. */
export const BILLING_PATH = "/agency/billing";

const STATUSES = ["none", "trialing", "active", "past_due", "paused", "canceled", "unpaid", "incomplete"] as const;

/**
 * The lock out of a failed response's data, or null when it is not a billing lock. Unknown or missing detail falls back
 * to a non-owner "unpaid" lock (the safe wording: no button, no claim about the cause).
 */
export function parseBillingLocked(data: unknown): BillingLockedDetail | null {
  if (!data || typeof data !== "object") return null;
  const body = data as { code?: unknown; billing?: unknown };
  if (body.code !== BILLING_LOCKED_CODE) return null;
  const raw = body.billing && typeof body.billing === "object" ? (body.billing as Record<string, unknown>) : {};
  const status = STATUSES.find((s) => s === raw.status) ?? "unpaid";
  return {
    status,
    pausedUntil: typeof raw.pausedUntil === "string" ? raw.pausedUntil : null,
    owner: raw.owner === true,
  };
}

/** Tells the app the agency is locked. Safe to call anywhere (no window = nothing happens). */
export function dispatchBillingLocked(target: Pick<Window, "dispatchEvent"> | null | undefined, detail: BillingLockedDetail): void {
  target?.dispatchEvent(new CustomEvent<BillingLockedDetail>(BILLING_LOCKED_EVENT, { detail }));
}

/** How many "not locked" status answers in a row lift the lock screen (one answer can be a stale cache on one instance). */
export const UNLOCK_CONFIRMATIONS = 2;

/** The running count of consecutive "not locked" answers: one more for an unlocked answer, back to zero for a locked one. */
export function nextUnlockStreak(streak: number, answerLocked: boolean): number {
  return answerLocked ? 0 : streak + 1;
}

export interface LockScreenCopy {
  title: string;
  /** Why it is locked. */
  reason: string;
  /** What to do next. */
  next: string;
  /** The owner's button; null for everyone else (they sign out or wait). */
  action: { label: string; path: string } | null;
}

const KEPT = "Nothing has been deleted: your clients, quotes and bookings are kept.";

/** The words on the "Your account is locked" screen. */
export function lockScreenCopy(lock: BillingLockedDetail): LockScreenCopy {
  const paused = lock.status === "paused";
  const ended = lock.status === "canceled";
  if (lock.owner) {
    const reason = paused
      ? `Your plan is paused${lock.pausedUntil ? ` until ${formatDayMonth(lock.pausedUntil)}` : ""}.`
      : ended
        ? "Your plan has ended."
        : "Your last payment didn’t go through, so your plan is on hold.";
    return {
      title: "Your account is locked",
      reason,
      next: paused
        ? `Your team can’t sign in until you resume. ${KEPT}`
        : `Your team can’t sign in until you pay or choose a plan. ${KEPT}`,
      action: { label: paused ? "Open Billing to resume" : "Open Billing", path: BILLING_PATH },
    };
  }
  return {
    title: "Your account is locked",
    reason: `Your agency’s Travana plan is ${paused ? "paused" : "unpaid"}.`,
    next: `Please contact your agency owner. ${KEPT}`,
    action: null,
  };
}

/**
 * Whether the lock screen replaces the app. The owner is let through to Billing (the screen's own button leads there) so
 * they can pay; everything else, for everyone, is held at the screen.
 */
export function holdsAtLockScreen(lock: BillingLockedDetail | null, location: string): boolean {
  if (!lock) return false;
  if (lock.owner && (location === BILLING_PATH || location.startsWith(`${BILLING_PATH}/`))) return false;
  return true;
}
