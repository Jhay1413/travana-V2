import { describe, it, expect } from "vitest";
import { addMonthsUtc, billingIdempotencyKey, classifyPlanChange, periodPriceCents, planChangeBlockers, startOfUtcDay } from "./billing-plan-change";

const starter = { code: "starter", priceCents: 4900, priceCentsYearly: 49000 };
const growth = { code: "growth", priceCents: 9900, priceCentsYearly: 99000 };
// Same monthly-equivalent as growth on a different plan, to cover "equal price".
const twin = { code: "twin", priceCents: 9900, priceCentsYearly: 99000 };

describe("periodPriceCents", () => {
  it("returns the price of the interval, null when there is no yearly price", () => {
    expect(periodPriceCents(growth, "month")).toBe(9900);
    expect(periodPriceCents(growth, "year")).toBe(99000);
    expect(periodPriceCents({ code: "x", priceCents: 100, priceCentsYearly: null }, "year")).toBeNull();
  });
});

describe("classifyPlanChange", () => {
  it("the same plan on the same interval is unchanged", () => {
    expect(classifyPlanChange(growth, "month", growth, "month").direction).toBe("unchanged");
    expect(classifyPlanChange(growth, "year", growth, "year").direction).toBe("unchanged");
  });

  it("a dearer plan is an upgrade that takes effect now, on either interval", () => {
    expect(classifyPlanChange(starter, "month", growth, "month")).toEqual({ direction: "upgrade", timing: "immediate" });
    expect(classifyPlanChange(starter, "year", growth, "year")).toEqual({ direction: "upgrade", timing: "immediate" });
  });

  it("a cheaper plan is a downgrade at renewal, on either interval", () => {
    expect(classifyPlanChange(growth, "month", starter, "month")).toEqual({ direction: "downgrade", timing: "renewal" });
    expect(classifyPlanChange(growth, "year", starter, "year")).toEqual({ direction: "downgrade", timing: "renewal" });
  });

  it("compares the monthly equivalent when the intervals differ", () => {
    // starter yearly = 4083/month, cheaper than growth monthly 9900: downgrade
    expect(classifyPlanChange(growth, "month", starter, "year")).toEqual({ direction: "downgrade", timing: "renewal" });
    // growth yearly (8250/month) is dearer than starter monthly (4900): upgrade
    expect(classifyPlanChange(starter, "month", growth, "year")).toEqual({ direction: "upgrade", timing: "immediate" });
    // growth monthly (9900) is dearer than starter yearly: upgrade even from yearly to monthly
    expect(classifyPlanChange(starter, "year", growth, "month")).toEqual({ direction: "upgrade", timing: "immediate" });
  });

  it("the same plan monthly -> yearly is now, yearly -> monthly is at renewal", () => {
    expect(classifyPlanChange(growth, "month", growth, "year")).toEqual({ direction: "cycle_change", timing: "immediate" });
    expect(classifyPlanChange(growth, "year", growth, "month")).toEqual({ direction: "cycle_change", timing: "renewal" });
  });

  it("an equal price on another plan takes effect now and is not called an upgrade or downgrade", () => {
    expect(classifyPlanChange(growth, "month", twin, "month")).toEqual({ direction: "same_price", timing: "immediate" });
    expect(classifyPlanChange(growth, "year", twin, "year")).toEqual({ direction: "same_price", timing: "immediate" });
  });

  it("a plan without a yearly price is compared as twelve monthly payments", () => {
    const noYearly = { code: "flat", priceCents: 4900, priceCentsYearly: null };
    expect(classifyPlanChange(noYearly, "year", starter, "month").direction).toBe("same_price");
  });
});

describe("planChangeBlockers", () => {
  const plan = { name: "Starter", seatLimit: 3, branchLimit: 1 };

  it("is empty when the agency fits, including exactly at the limit", () => {
    expect(planChangeBlockers(plan, { seatsUsed: 3, branchesUsed: 1 })).toEqual([]);
  });

  it("names the users over the limit", () => {
    const reasons = planChangeBlockers(plan, { seatsUsed: 7, branchesUsed: 1 });
    expect(reasons).toEqual(["You have 7 users and Starter includes 3. Remove 4 users first."]);
  });

  it("names the branches over the limit, and both reasons together", () => {
    const reasons = planChangeBlockers(plan, { seatsUsed: 4, branchesUsed: 3 });
    expect(reasons).toHaveLength(2);
    expect(reasons[0]).toContain("Remove 1 user first");
    expect(reasons[1]).toContain("You have 3 branches and Starter includes 1. Remove 2 branches first.");
  });

  it("an unlimited plan never blocks", () => {
    expect(planChangeBlockers({ name: "Pro", seatLimit: null, branchLimit: null }, { seatsUsed: 500, branchesUsed: 50 })).toEqual([]);
  });
});

describe("addMonthsUtc / startOfUtcDay", () => {
  it("adds calendar months", () => {
    expect(addMonthsUtc(new Date("2026-12-18T10:00:00Z"), 1).toISOString()).toBe("2027-01-18T10:00:00.000Z");
    expect(addMonthsUtc(new Date("2026-12-18T10:00:00Z"), -12).toISOString()).toBe("2025-12-18T10:00:00.000Z");
  });

  it("never overflows into the next month", () => {
    expect(addMonthsUtc(new Date("2027-01-31T00:00:00Z"), 1).toISOString()).toBe("2027-02-28T00:00:00.000Z");
    expect(addMonthsUtc(new Date("2028-01-31T00:00:00Z"), 1).toISOString()).toBe("2028-02-29T00:00:00.000Z");
  });

  it("start of day is midnight UTC", () => {
    expect(startOfUtcDay(new Date("2026-12-18T23:59:59Z")).toISOString()).toBe("2026-12-18T00:00:00.000Z");
  });
});

describe("billingIdempotencyKey", () => {
  it("is the same for the same inputs and different when any part differs", () => {
    const a = billingIdempotencyKey("plan-now", "o1", "sub_1", "price_2", 1000);
    expect(billingIdempotencyKey("plan-now", "o1", "sub_1", "price_2", 1000)).toBe(a);
    expect(billingIdempotencyKey("plan-now", "o1", "sub_1", "price_2", 1001)).not.toBe(a);
    expect(billingIdempotencyKey("plan-now", "o2", "sub_1", "price_2", 1000)).not.toBe(a);
    expect(billingIdempotencyKey("plan-schedule", "o1", "sub_1", "price_2", 1000)).not.toBe(a);
  });

  it("writes null as a dash and stays well under Stripe's 255 character limit", () => {
    const key = billingIdempotencyKey("checkout", "00000000-0000-0000-0000-000000000000", "price_1", null, "abcdef1234");
    expect(key).toBe("billing:checkout:00000000-0000-0000-0000-000000000000:price_1:-:abcdef1234");
    expect(key.length).toBeLessThan(255);
  });
});
