import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

const events = new EventTarget();

beforeEach(() => {
  vi.resetModules();
  vi.stubGlobal("window", events);
});
afterEach(() => vi.unstubAllGlobals());

async function load() {
  const store = await import("./billing-lock-store");
  const lock = await import("./billing-lock");
  store.setBillingLock(null);
  return { ...store, ...lock };
}

describe("billing lock store", () => {
  it("starts unlocked and takes the lock from the billing:locked event, with no React mounted yet", async () => {
    const { getBillingLock, dispatchBillingLocked } = await load();
    expect(getBillingLock()).toBeNull();
    dispatchBillingLocked(events as unknown as Window, { status: "unpaid", pausedUntil: null, owner: true });
    expect(getBillingLock()).toEqual({ status: "unpaid", pausedUntil: null, owner: true });
  });

  it("tells subscribers once per real change, not for the same lock again, and stops after unsubscribe", async () => {
    const { setBillingLock, subscribeBillingLock } = await load();
    const seen = vi.fn();
    const unsubscribe = subscribeBillingLock(seen);
    const lockA = { status: "unpaid", pausedUntil: null, owner: false } as const;
    setBillingLock(lockA);
    setBillingLock({ ...lockA });
    expect(seen).toHaveBeenCalledTimes(1);
    setBillingLock({ ...lockA, owner: true });
    expect(seen).toHaveBeenCalledTimes(2);
    unsubscribe();
    setBillingLock(null);
    expect(seen).toHaveBeenCalledTimes(2);
  });

  it("clears with null (after the owner paid, or 'check again')", async () => {
    const { setBillingLock, getBillingLock } = await load();
    setBillingLock({ status: "paused", pausedUntil: null, owner: true });
    setBillingLock(null);
    expect(getBillingLock()).toBeNull();
  });
});
