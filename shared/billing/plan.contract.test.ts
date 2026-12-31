import { describe, it, expect } from "vitest";
import { createPlanBodySchema, planAllowancesSchema, planExtraPricesSchema, updatePlanBodySchema } from "./plan.contract";

describe("plan allowances", () => {
  it("accepts social and scrape allowances", () => {
    expect(planAllowancesSchema.parse({ socialMonthly: 30, scrapeMonthly: 0 })).toEqual({ socialMonthly: 30, scrapeMonthly: 0 });
  });

  it("rejects negatives, fractions and unknown keys", () => {
    expect(planAllowancesSchema.safeParse({ socialMonthly: -1 }).success).toBe(false);
    expect(planAllowancesSchema.safeParse({ scrapeMonthly: 1.5 }).success).toBe(false);
    expect(planAllowancesSchema.safeParse({ storage: 1 }).success).toBe(false);
  });
});

describe("plan extra prices", () => {
  it("accepts any subset of the four prices within range", () => {
    expect(planExtraPricesSchema.safeParse({}).success).toBe(true);
    const all = { whatsappPence: 4, smsPence: 0, socialPence: 100_000, scrapePence: 25 };
    expect(planExtraPricesSchema.parse(all)).toEqual(all);
  });

  it("rejects out of range, fractional and unknown values", () => {
    for (const bad of [{ smsPence: -1 }, { smsPence: 100_001 }, { whatsappPence: 4.5 }, { emailPence: 1 }]) {
      expect(planExtraPricesSchema.safeParse(bad).success).toBe(false);
    }
  });

  it("accepts null on update only, to remove a key", () => {
    const base = { code: "starter", name: "Starter", priceCents: 4900 };
    for (const patch of [{ allowances: { whatsappMonthly: null, scrapeMonthly: 3 } }, { extraPrices: { smsPence: null } }]) {
      expect(updatePlanBodySchema.parse(patch)).toEqual(patch);
      expect(createPlanBodySchema.safeParse({ ...base, ...patch }).success).toBe(false);
    }
    expect(updatePlanBodySchema.safeParse({ allowances: { storage: null } }).success).toBe(false);
    expect(updatePlanBodySchema.safeParse({ extraPrices: { emailPence: null } }).success).toBe(false);
    expect(updatePlanBodySchema.safeParse({ allowances: { smsMonthly: -1 } }).success).toBe(false);
    expect(updatePlanBodySchema.safeParse({ extraPrices: { smsPence: 100_001 } }).success).toBe(false);
  });

  it("is accepted on plan create and update", () => {
    const base = { code: "starter", name: "Starter", priceCents: 4900 };
    expect(createPlanBodySchema.safeParse({ ...base, extraPrices: { smsPence: 5 } }).success).toBe(true);
    expect(updatePlanBodySchema.safeParse({ extraPrices: { smsPence: 5 } }).success).toBe(true);
    expect(updatePlanBodySchema.safeParse({ extraPrices: { nope: 5 } }).success).toBe(false);
  });
});
