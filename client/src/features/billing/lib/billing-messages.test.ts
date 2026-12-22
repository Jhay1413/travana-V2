import { describe, it, expect } from "vitest";
import type { PlanChangePreview } from "../types";
import {
  cancelScheduledMessage,
  invoiceEmailedMessage,
  parseStripeReturn,
  pausedMessage,
  planChangedMessage,
  planConfirmText,
  promoAppliedMessage,
  withoutStripeReturn,
} from "./billing-messages";

const base: PlanChangePreview = {
  planCode: "growth", planName: "Growth", interval: "month", direction: "upgrade", timing: "immediate", effectiveAt: "2026-12-18T10:00:00.000Z",
  amountDueTodayCents: 3000, vatTodayCents: 600, payTodayCents: 3600, recurringCents: 9900, currency: "gbp", blocked: false, blockedReasons: [],
};

describe("planConfirmText", () => {
  it("an upgrade says what is paid today and then each month, before VAT", () => {
    expect(planConfirmText(base)).toBe("Upgrade to Growth now. You’ll pay £30.00 + VAT today for the rest of this period, then £99 + VAT a month.");
  });

  it("a yearly upgrade talks about a year", () => {
    expect(planConfirmText({ ...base, interval: "year", recurringCents: 99000 })).toContain("then £990 + VAT a year.");
  });

  it("a downgrade names the date and keeps the current plan until then", () => {
    const text = planConfirmText({ ...base, planName: "Starter", direction: "downgrade", timing: "renewal", amountDueTodayCents: 0, recurringCents: 4900, effectiveAt: "2027-01-01T00:00:00.000Z" });
    expect(text).toBe("Downgrade to Starter from 1 January. You keep your current plan until then, then pay £49 + VAT a month.");
  });

  it("switching to yearly now and back to monthly at renewal read as billing changes, not plan changes", () => {
    expect(planConfirmText({ ...base, direction: "cycle_change", interval: "year", recurringCents: 99000 })).toBe(
      "Switch to yearly billing on Growth now. You’ll pay £30.00 + VAT today, then £990 + VAT a year.",
    );
    expect(planConfirmText({ ...base, direction: "cycle_change", timing: "renewal", effectiveAt: "2027-01-18T00:00:00.000Z" })).toBe(
      "Switch to monthly billing from 18 January. You stay on your current plan until then, then pay £99 + VAT a month.",
    );
  });

  it("an equal-price move says Switch", () => {
    expect(planConfirmText({ ...base, direction: "same_price", amountDueTodayCents: 0, vatTodayCents: 0, payTodayCents: 0 })).toBe("Switch to Growth now. You’ll pay £0.00 + VAT today, then £99 + VAT a month.");
  });

  it("account credit or a discount: net and VAT stay as Stripe's, and what is really taken is said once", () => {
    // £30 net, £6 VAT, but £20 of credit on the account: £16 is taken today.
    expect(planConfirmText({ ...base, payTodayCents: 1600 })).toBe(
      "Upgrade to Growth now. You’ll pay £30.00 + VAT today for the rest of this period, then £99 + VAT a month. After your account credit and discounts you’ll actually be charged £16.00 (VAT included).",
    );
    // Fully covered by credit: nothing is taken.
    expect(planConfirmText({ ...base, payTodayCents: 0 })).toContain("actually be charged £0.00 (VAT included)");
  });

  it("says nothing extra when nothing is deducted", () => {
    expect(planConfirmText(base)).not.toContain("actually");
  });

  it("a blocked change explains why, with every reason", () => {
    const text = planConfirmText({ ...base, blocked: true, planName: "Starter", blockedReasons: ["You have 7 users and Starter includes 3. Remove 4 users first.", "You have 2 branches and Starter includes 1. Remove 1 branch first."] });
    expect(text).toBe("You can’t move to Starter yet. You have 7 users and Starter includes 3. Remove 4 users first. You have 2 branches and Starter includes 1. Remove 1 branch first.");
  });
});

describe("status bar messages", () => {
  it("plan changed: now, or at renewal", () => {
    expect(planChangedMessage({ planCode: "growth", planName: "Growth", interval: "month", timing: "immediate", effectiveAt: base.effectiveAt })).toBe(
      "You’re now on Travana Growth. The change shows on your next invoice.",
    );
    expect(planChangedMessage({ planCode: "starter", planName: "Starter", interval: "month", timing: "renewal", effectiveAt: "2027-01-01T00:00:00.000Z" })).toBe(
      "Your plan will change to Travana Starter on 1 January. Until then nothing changes.",
    );
  });

  it("paused, cancel scheduled, promo and invoice email", () => {
    expect(pausedMessage({ resumesAt: "2027-02-01T00:00:00.000Z" })).toBe("Plan paused for 1 month. You won’t be charged, and everything restarts on 1 February.");
    expect(cancelScheduledMessage({ endsAt: "2026-12-31T00:00:00.000Z" })).toBe("Your plan will end on 31 December. You can change your mind any time before then.");
    expect(cancelScheduledMessage({ endsAt: null })).toContain("the last day of your billing period");
    expect(promoAppliedMessage("10% off")).toBe("10% off applied. It comes off your next invoice.");
    expect(invoiceEmailedMessage(["a@x.test", "b@x.test"])).toBe("Invoice sent to a@x.test, b@x.test.");
  });
});

describe("Stripe return parameters", () => {
  it("reads checkout and setup results, and ignores everything else", () => {
    expect(parseStripeReturn("?checkout=success")).toEqual({ kind: "checkout", result: "success" });
    expect(parseStripeReturn("?checkout=cancel")).toEqual({ kind: "checkout", result: "cancel" });
    expect(parseStripeReturn("?setup=success")).toEqual({ kind: "setup", result: "success" });
    expect(parseStripeReturn("?setup=cancel&x=1")).toEqual({ kind: "setup", result: "cancel" });
    expect(parseStripeReturn("")).toBeNull();
    expect(parseStripeReturn("?checkout=maybe")).toBeNull();
  });

  it("strips only its own parameters", () => {
    expect(withoutStripeReturn("?checkout=success")).toBe("");
    expect(withoutStripeReturn("?checkout=success&tab=plan")).toBe("?tab=plan");
    expect(withoutStripeReturn("?setup=cancel")).toBe("");
  });
});
