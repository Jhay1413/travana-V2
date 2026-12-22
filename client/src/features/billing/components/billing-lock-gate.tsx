import { useEffect, useRef, type ReactNode } from "react";
import { useLocation } from "wouter";
import { useQueryClient } from "@tanstack/react-query";
import { useAuth } from "@/hooks/use-auth";
import { useBillingStatus } from "../api/use-billing-queries";
import { holdsAtLockScreen, nextUnlockStreak, UNLOCK_CONFIRMATIONS } from "../lib/billing-lock";
import { setBillingLock, useBillingLock } from "../lib/billing-lock-store";
import { BillingLockedScreen } from "./billing-locked-screen";

/** How often the owner's lock screen / Billing page asks whether the lock has lifted (a cheap, database-only call). */
const RECOVERY_POLL_MS = 10_000;

/**
 * Wraps the signed-in app. While the agency is locked (a 403 BILLING_LOCKED has been seen) it replaces the app with the
 * lock screen, except that the owner may open Billing to pay. When the owner pays and the lock lifts, the app comes back
 * on its own, after TWO "not locked" answers in a row (so a stale answer from one server cannot bounce the screen);
 * anyone can also press "Check again".
 */
export function BillingLockGate({ children }: { children: ReactNode }) {
  const lock = useBillingLock();
  const [location, navigate] = useLocation();
  const queryClient = useQueryClient();
  const { logout, isLoggingOut } = useAuth();

  // Only the owner may call /billing/status while locked, so only the owner polls.
  const status = useBillingStatus(lock?.owner === true, RECOVERY_POLL_MS);
  const streak = useRef(0);

  useEffect(() => {
    if (!lock) {
      streak.current = 0;
      return;
    }
    // A cached answer from before the lock does not count: only a finished fetch does.
    if (status.data === undefined || status.isFetching) return;
    streak.current = nextUnlockStreak(streak.current, status.data.locked);
    if (streak.current >= UNLOCK_CONFIRMATIONS) {
      streak.current = 0;
      setBillingLock(null);
      // Everything that failed with 403 while locked is stale now.
      void queryClient.invalidateQueries();
    }
    // One step per finished answer (dataUpdatedAt), not per render.
  },[status.dataUpdatedAt, status.isFetching, lock]);

  const recheck = (): void => {
    setBillingLock(null);
    void queryClient.invalidateQueries();
  };

  if (lock && holdsAtLockScreen(lock, location)) {
    return <BillingLockedScreen lock={lock} onOpenBilling={navigate} onRecheck={recheck} onSignOut={() => logout()} signingOut={isLoggingOut} />;
  }
  return <>{children}</>;
}
