import { describe, it, expect } from "vitest";
import { showPastDueBanner } from "./past-due-banner";

const base = { billingMode: "stripe", status: "past_due", locked: false, pausedUntil: null } as const;

describe("showPastDueBanner", () => {
  it("shows while Stripe is retrying a payment", () => {
    expect(showPastDueBanner(base)).toBe(true);
  });

  it("is hidden before the status has loaded", () => {
    expect(showPastDueBanner(undefined)).toBe(false);
  });

  it("is hidden for every other status", () => {
    for (const status of ["none", "trialing", "active", "paused", "canceled", "unpaid", "incomplete"] as const) {
      expect(showPastDueBanner({ ...base, status })).toBe(false);
    }
  });

  it("is hidden for a manual-mode agency and once the lock has taken over", () => {
    expect(showPastDueBanner({ ...base, billingMode: "manual" })).toBe(false);
    expect(showPastDueBanner({ ...base, locked: true })).toBe(false);
  });
});
