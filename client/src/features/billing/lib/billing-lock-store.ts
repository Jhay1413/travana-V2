import { useSyncExternalStore } from "react";
import type { BillingLockedDetail } from "@shared/billing/billing-lock.contract";
import { BILLING_LOCKED_EVENT } from "./billing-lock";

/**
 * The app's one "the agency is locked" flag. It lives outside React and listens from the moment this module loads, so a
 * 403 that arrives in the first burst of requests (children run their effects before their parents) is never missed.
 */
let current: BillingLockedDetail | null = null;
const listeners = new Set<() => void>();

function emit(): void {
  for (const l of listeners) l();
}

export function setBillingLock(next: BillingLockedDetail | null): void {
  const same = current === next || (current !== null && next !== null && current.status === next.status && current.pausedUntil === next.pausedUntil && current.owner === next.owner);
  if (same) return;
  current = next;
  emit();
}

export function getBillingLock(): BillingLockedDetail | null {
  return current;
}

export function subscribeBillingLock(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function useBillingLock(): BillingLockedDetail | null {
  return useSyncExternalStore(subscribeBillingLock, getBillingLock, getBillingLock);
}

if (typeof window !== "undefined") {
  window.addEventListener(BILLING_LOCKED_EVENT, (event) => {
    const detail = (event as CustomEvent<BillingLockedDetail>).detail;
    if (detail) setBillingLock(detail);
  });
}
