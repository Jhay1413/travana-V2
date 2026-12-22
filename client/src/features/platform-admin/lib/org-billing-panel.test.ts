import { describe, it, expect } from "vitest";
import { billingModeLabel, formatMoney, formatWhen, lockLabel, panelActions, parseCreditPounds } from "./org-billing-panel";

describe("parseCreditPounds", () => {
  it("accepts pounds and pence, with an optional £ and thousands commas", () => {
    expect(parseCreditPounds("25")).toEqual({ ok: true, pounds: 25 });
    expect(parseCreditPounds(" £25.50 ")).toEqual({ ok: true, pounds: 25.5 });
    expect(parseCreditPounds("0.01")).toEqual({ ok: true, pounds: 0.01 });
    expect(parseCreditPounds("1,000")).toEqual({ ok: true, pounds: 1000 });
  });

  it("explains blank, malformed, zero and over-limit amounts", () => {
    expect(parseCreditPounds("")).toMatchObject({ ok: false, error: "Enter an amount in pounds." });
    expect(parseCreditPounds("abc")).toMatchObject({ ok: false });
    expect(parseCreditPounds("-5")).toMatchObject({ ok: false });
    expect(parseCreditPounds("1.234")).toMatchObject({ ok: false, error: expect.stringContaining("pounds and pence") });
    expect(parseCreditPounds("0")).toMatchObject({ ok: false, error: "Enter an amount above £0." });
    expect(parseCreditPounds("1000.01")).toMatchObject({ ok: false, error: "A single credit can be at most £1,000." });
    expect(parseCreditPounds("5000")).toMatchObject({ ok: false });
  });
});

describe("formatting", () => {
  it("formats pence as pounds and times in UK time, with a dash for nothing", () => {
    expect(formatMoney(12000, "gbp")).toBe("£120.00");
    expect(formatMoney(2550, "GBP")).toBe("£25.50");
    expect(formatWhen(null)).toBe("—");
    expect(formatWhen("2026-12-18T10:05:00.000Z")).toBe("18 Dec 2026, 10:05");
    expect(formatWhen("2026-07-01T10:05:00.000Z")).toBe("1 Jul 2026, 11:05");
  });
});

describe("labels", () => {
  it("names the billing mode and the lock", () => {
    expect(billingModeLabel("manual")).toBe("Managed by Travana");
    expect(billingModeLabel("stripe")).toBe("Pays through Stripe");
    expect(lockLabel({ locked: true, billingMode: "stripe" })).toContain("Locked");
    expect(lockLabel({ locked: false, billingMode: "stripe" })).toBe("Not locked");
    expect(lockLabel({ locked: false, billingMode: "manual" })).toContain("Never locked");
  });
});

describe("panelActions", () => {
  const stripeLive = { billingMode: "stripe", hasLiveSubscription: true, stripeCustomerId: "cus_1", stripeSubscriptionId: "sub_1", configured: true } as const;

  it("a manual agency can be switched to Stripe (when the server has a key) and nothing else", () => {
    const a = panelActions({ ...stripeLive, billingMode: "manual", hasLiveSubscription: false, stripeCustomerId: null, stripeSubscriptionId: null });
    expect(a).toEqual({ canSwitchToStripe: true, canSwitchToManual: false, manualBlockedReason: null, canResync: false, canGrantCredit: false });
    expect(panelActions({ ...stripeLive, billingMode: "manual", configured: false }).canSwitchToStripe).toBe(false);
  });

  it("a Stripe agency with a live subscription cannot go back to manual, and says why; it can resync and take credit", () => {
    const a = panelActions(stripeLive);
    expect(a).toMatchObject({ canSwitchToStripe: false, canSwitchToManual: false, canResync: true, canGrantCredit: true });
    expect(a.manualBlockedReason).toContain("live subscription");
  });

  it("a Stripe agency with no subscription can go back to manual, but has nothing to resync; credit needs a customer", () => {
    const a = panelActions({ ...stripeLive, hasLiveSubscription: false, stripeSubscriptionId: null, stripeCustomerId: null });
    expect(a).toMatchObject({ canSwitchToManual: true, manualBlockedReason: null, canResync: false, canGrantCredit: false });
  });

  it("resync and credit are off when the server has no Stripe key", () => {
    const a = panelActions({ ...stripeLive, configured: false });
    expect(a).toMatchObject({ canResync: false, canGrantCredit: false });
  });
});
