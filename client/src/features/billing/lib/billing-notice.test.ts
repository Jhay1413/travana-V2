import { describe, it, expect } from "vitest";
import { billingNotice } from "./billing-notice";

const base = { configured: true, billingMode: "stripe" as const, status: "active" as const, locked: false, pausedUntil: null };

describe("billingNotice", () => {
  it("a healthy Stripe agency has no banner", () => {
    expect(billingNotice(base)).toBeNull();
    expect(billingNotice({ ...base, status: "trialing" })).toBeNull();
  });

  it("a manual-mode agency is told Travana manages the plan (even without Stripe configured)", () => {
    expect(billingNotice({ ...base, billingMode: "manual", status: "none" })?.testId).toBe("banner-billing-managed");
    expect(billingNotice({ ...base, billingMode: "manual", configured: false })?.testId).toBe("banner-billing-managed");
  });

  it("a Stripe agency on a server without Stripe is told online billing is unavailable", () => {
    expect(billingNotice({ ...base, configured: false })?.testId).toBe("banner-billing-not-configured");
  });

  it("past due is amber; unpaid, ended or locked is red; paused names the restart date", () => {
    expect(billingNotice({ ...base, status: "past_due" })).toMatchObject({ tone: "amber", testId: "banner-billing-past-due" });
    for (const status of ["unpaid", "canceled"] as const) expect(billingNotice({ ...base, status })).toMatchObject({ tone: "red", testId: "banner-billing-locked" });
    expect(billingNotice({ ...base, locked: true })).toMatchObject({ tone: "red" });
    const paused = billingNotice({ ...base, status: "paused", pausedUntil: "2027-02-01T12:00:00Z" });
    expect(paused?.text).toContain("until 1 February");
  });
});
