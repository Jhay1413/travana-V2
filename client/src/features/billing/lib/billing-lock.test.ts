import { describe, it, expect, vi } from "vitest";
import {
  BILLING_LOCKED_EVENT,
  BILLING_PATH,
  dispatchBillingLocked,
  holdsAtLockScreen,
  lockScreenCopy,
  nextUnlockStreak,
  parseBillingLocked,
  UNLOCK_CONFIRMATIONS,
} from "./billing-lock";

const staffLock = { status: "unpaid", pausedUntil: null, owner: false } as const;
const ownerLock = { status: "unpaid", pausedUntil: null, owner: true } as const;

describe("parseBillingLocked", () => {
  it("reads the lock out of the server's 403 body", () => {
    expect(parseBillingLocked({ message: "x", code: "BILLING_LOCKED", billing: { status: "paused", pausedUntil: "2027-01-05T00:00:00.000Z", owner: true } })).toEqual({
      status: "paused", pausedUntil: "2027-01-05T00:00:00.000Z", owner: true,
    });
  });

  it("is null for any other error body, so a plain 403 never shows the lock screen", () => {
    for (const bad of [null, undefined, "x", 3, {}, { code: "ORG_SUSPENDED" }, { code: "FORBIDDEN", billing: { status: "unpaid" } }]) {
      expect(parseBillingLocked(bad)).toBeNull();
    }
  });

  it("falls back to a non-owner 'unpaid' lock when the detail is missing or odd", () => {
    expect(parseBillingLocked({ code: "BILLING_LOCKED" })).toEqual({ status: "unpaid", pausedUntil: null, owner: false });
    expect(parseBillingLocked({ code: "BILLING_LOCKED", billing: { status: "weird", pausedUntil: 5, owner: "yes" } })).toEqual({ status: "unpaid", pausedUntil: null, owner: false });
  });
});

describe("dispatchBillingLocked", () => {
  it("fires billing:locked on the window with the lock as detail", () => {
    const target = new EventTarget();
    const seen = vi.fn();
    target.addEventListener(BILLING_LOCKED_EVENT, (e) => seen((e as CustomEvent).detail));
    dispatchBillingLocked(target as unknown as Window, ownerLock);
    expect(seen).toHaveBeenCalledWith(ownerLock);
  });

  it("does nothing without a window", () => {
    expect(() => dispatchBillingLocked(null, ownerLock)).not.toThrow();
  });
});

describe("lockScreenCopy", () => {
  it("tells the owner why, that data is kept, and gives the Billing button", () => {
    const copy = lockScreenCopy(ownerLock);
    expect(copy.reason).toContain("payment didn’t go through");
    expect(copy.next).toContain("kept");
    expect(copy.action).toEqual({ label: "Open Billing", path: "/agency/billing" });
  });

  it("names the restart date when the plan is paused, and offers to resume", () => {
    const copy = lockScreenCopy({ status: "paused", pausedUntil: "2027-02-01T12:00:00.000Z", owner: true });
    expect(copy.reason).toBe("Your plan is paused until 1 February.");
    expect(copy.action?.label).toBe("Open Billing to resume");
  });

  it("says a paused plan without a date plainly, and an ended plan as ended", () => {
    expect(lockScreenCopy({ status: "paused", pausedUntil: null, owner: true }).reason).toBe("Your plan is paused.");
    expect(lockScreenCopy({ status: "canceled", pausedUntil: null, owner: true }).reason).toBe("Your plan has ended.");
  });

  it("tells other staff to contact their owner, with no button and no payment detail", () => {
    const copy = lockScreenCopy(staffLock);
    expect(copy.reason).toBe("Your agency’s Travana plan is unpaid.");
    expect(copy.next).toContain("contact your agency owner");
    expect(copy.next).toContain("kept");
    expect(copy.action).toBeNull();
    expect(lockScreenCopy({ status: "paused", pausedUntil: "2027-02-01T12:00:00.000Z", owner: false }).reason).toBe("Your agency’s Travana plan is paused.");
  });
});

describe("nextUnlockStreak", () => {
  it("needs two unlocked answers in a row, and any locked answer starts the count again", () => {
    expect(UNLOCK_CONFIRMATIONS).toBe(2);
    let streak = 0;
    streak = nextUnlockStreak(streak, false);
    expect(streak).toBe(1);
    expect(streak >= UNLOCK_CONFIRMATIONS).toBe(false);
    streak = nextUnlockStreak(streak, true); // a stale "unlocked" followed by the truth
    expect(streak).toBe(0);
    streak = nextUnlockStreak(streak, false);
    streak = nextUnlockStreak(streak, false);
    expect(streak >= UNLOCK_CONFIRMATIONS).toBe(true);
  });
});

describe("holdsAtLockScreen", () => {
  it("never holds when there is no lock", () => {
    expect(holdsAtLockScreen(null, "/agent-overview")).toBe(false);
  });

  it("holds other staff on every page, Billing included", () => {
    expect(holdsAtLockScreen(staffLock, "/agent-overview")).toBe(true);
    expect(holdsAtLockScreen(staffLock, BILLING_PATH)).toBe(true);
  });

  it("holds the owner everywhere except Billing", () => {
    expect(holdsAtLockScreen(ownerLock, "/agent-overview")).toBe(true);
    expect(holdsAtLockScreen(ownerLock, "/agency/overview")).toBe(true);
    expect(holdsAtLockScreen(ownerLock, "/agency/billing")).toBe(false);
    expect(holdsAtLockScreen(ownerLock, "/agency/billing/invoices")).toBe(false);
    expect(holdsAtLockScreen(ownerLock, "/agency/billingx")).toBe(true);
  });
});
