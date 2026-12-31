import { describe, it, expect } from "vitest";
import {
  buildCreateInput,
  buildUpdateInput,
  centsToPounds,
  emptyPlanForm,
  planToForm,
  poundsToCents,
  withMonthly,
  withYearly,
} from "./plan-form";
import type { PlanCatalogueEntry } from "@shared/billing/plan.contract";

describe("poundsToCents", () => {
  it.each([
    ["49", 4900],
    ["49.5", 4950],
    ["49.50", 4950],
    ["£12.34", 1234],
    ["0", 0],
  ])("%s -> %s", (text, cents) => expect(poundsToCents(text)).toBe(cents));

  it("blank is null and bad input is undefined", () => {
    expect(poundsToCents("  ")).toBeNull();
    expect(poundsToCents("-5")).toBeUndefined();
    expect(poundsToCents("4.999")).toBeUndefined();
    expect(poundsToCents("abc")).toBeUndefined();
  });
});

describe("yearly prefill", () => {
  it("fills yearly at 10x monthly while the admin has not touched it", () => {
    const form = withMonthly(emptyPlanForm(), "49");
    expect(form.yearly).toBe("490.00");
    expect(withMonthly(form, "50").yearly).toBe("500.00");
  });

  it("stops following the monthly price once yearly is edited", () => {
    const edited = withYearly(withMonthly(emptyPlanForm(), "49"), "450");
    expect(withMonthly(edited, "60").yearly).toBe("450");
  });

  it("clears the prefill when the monthly price is not a valid amount", () => {
    expect(withMonthly(withMonthly(emptyPlanForm(), "49"), "x").yearly).toBe("");
  });
});

describe("buildCreateInput", () => {
  const filled = () => ({ ...withMonthly({ ...emptyPlanForm(), code: "team", name: " Team " }, "20") });

  it("builds pence, trims, and maps blanks to null / not-set", () => {
    const r = buildCreateInput(filled());
    expect(r).toEqual({
      ok: true,
      input: {
        code: "team", name: "Team", tagline: null, priceCents: 2000, priceCentsYearly: 20000, seatLimit: null,
        branchLimit: null, allowances: {}, extraPrices: {}, features: { isellCheck: true }, isPublic: true, sortOrder: 0,
      },
    });
  });

  it("sends the iSell booking check switch the Super Admin chose", () => {
    const off = buildCreateInput({ ...filled(), isellCheck: false });
    expect(off.ok && off.input.features).toEqual({ isellCheck: false });
    expect(emptyPlanForm().isellCheck).toBe(true);
  });

  it("carries limits and allowances", () => {
    const r = buildCreateInput({ ...filled(), seatLimit: "5", branchLimit: "2", whatsappMonthly: "1000", smsMonthly: "0", tagline: "Hi" });
    expect(r.ok && r.input).toMatchObject({ seatLimit: 5, branchLimit: 2, allowances: { whatsappMonthly: 1000, smsMonthly: 0 }, tagline: "Hi" });
  });

  it("carries the social and scrape allowances and the prices per extra", () => {
    const r = buildCreateInput({
      ...filled(), socialMonthly: "60", scrapeMonthly: "0", whatsappPence: "4", smsPence: " 5 ", socialPence: "0", scrapePence: "100000",
    });
    expect(r.ok && r.input.allowances).toEqual({ socialMonthly: 60, scrapeMonthly: 0 });
    expect(r.ok && r.input.extraPrices).toEqual({ whatsappPence: 4, smsPence: 5, socialPence: 0, scrapePence: 100_000 });
  });

  it("rejects allowances and prices outside the contract", () => {
    expect(buildCreateInput({ ...filled(), socialMonthly: "-1" }).ok).toBe(false);
    expect(buildCreateInput({ ...filled(), scrapeMonthly: "2147483648" }).ok).toBe(false);
    expect(buildCreateInput({ ...filled(), whatsappPence: "4.5" }).ok).toBe(false);
    expect(buildCreateInput({ ...filled(), scrapePence: "100001" })).toEqual({
      ok: false, error: "Price per extra deal scrape must be at most 100000",
    });
  });

  it("rejects a bad code, missing name, missing or bad prices, and bad numbers", () => {
    expect(buildCreateInput({ ...filled(), code: "Team Plan" }).ok).toBe(false);
    expect(buildCreateInput({ ...filled(), name: " " })).toEqual({ ok: false, error: "Name is required" });
    expect(buildCreateInput({ ...filled(), monthly: "" }).ok).toBe(false);
    expect(buildCreateInput({ ...filled(), monthly: "-1" }).ok).toBe(false);
    expect(buildCreateInput({ ...filled(), yearly: "abc" }).ok).toBe(false);
    expect(buildCreateInput({ ...filled(), seatLimit: "0" }).ok).toBe(false);
    expect(buildCreateInput({ ...filled(), smsMonthly: "1.5" }).ok).toBe(false);
  });

  it("allows no yearly price", () => {
    const r = buildCreateInput({ ...filled(), yearly: "", yearlyEdited: true });
    expect(r.ok && r.input.priceCentsYearly).toBeNull();
  });
});

describe("planToForm / buildUpdateInput", () => {
  const plan: PlanCatalogueEntry = {
    id: "1", code: "starter", name: "Starter", tagline: "Small", priceCents: 4900, priceCentsYearly: 49000, currency: "gbp",
    seatLimit: 10, branchLimit: null, allowances: { smsMonthly: 500 }, extraPrices: {}, features: null, isPublic: false, isActive: true,
    sortOrder: 10, stripeProductId: null, stripePriceMonthlyId: null, stripePriceYearlyId: null, createdAt: "", updatedAt: null,
  };

  it("round-trips a plan without sending the code", () => {
    const form = planToForm(plan);
    expect(form.monthly).toBe("49.00");
    expect(centsToPounds(plan.priceCentsYearly)).toBe("490.00");
    const r = buildUpdateInput(form);
    expect(r).toEqual({
      ok: true,
      input: {
        name: "Starter", tagline: "Small", priceCents: 4900, priceCentsYearly: 49000, seatLimit: 10, branchLimit: null,
        allowances: { whatsappMonthly: null, smsMonthly: 500, socialMonthly: null, scrapeMonthly: null, isellDaily: null },
        extraPrices: { whatsappPence: null, smsPence: null, socialPence: null, scrapePence: null },
        features: { isellCheck: true }, isPublic: false, sortOrder: 10,
      },
    });
    expect(r.ok && "code" in r.input).toBe(false);
  });

  it("loads every allowance and price, and sends null for a box the admin cleared", () => {
    const form = planToForm({
      ...plan,
      allowances: { whatsappMonthly: 1000, smsMonthly: 500, socialMonthly: 60, scrapeMonthly: 0 },
      extraPrices: { whatsappPence: 4, smsPence: 0, socialPence: 20, scrapePence: 10 },
    });
    expect(form).toMatchObject({
      socialMonthly: "60", scrapeMonthly: "0", whatsappPence: "4", smsPence: "0", socialPence: "20", scrapePence: "10",
    });
    const r = buildUpdateInput({ ...form, whatsappMonthly: "", socialPence: " " });
    expect(r.ok && r.input.allowances).toEqual({ whatsappMonthly: null, smsMonthly: 500, socialMonthly: 60, scrapeMonthly: 0, isellDaily: null });
    expect(r.ok && r.input.extraPrices).toEqual({ whatsappPence: 4, smsPence: 0, socialPence: null, scrapePence: 10 });
  });

  it("reads the iSell switch from features: missing counts as on, false is off", () => {
    expect(planToForm(plan).isellCheck).toBe(true);
    expect(planToForm({ ...plan, features: {} }).isellCheck).toBe(true);
    expect(planToForm({ ...plan, features: { isellCheck: true } }).isellCheck).toBe(true);
    expect(planToForm({ ...plan, features: { isellCheck: false } }).isellCheck).toBe(false);
    const r = buildUpdateInput(planToForm({ ...plan, features: { isellCheck: false } }));
    expect(r.ok && r.input.features).toEqual({ isellCheck: false });
  });

  it("does not re-prefill yearly when editing an existing plan's monthly price", () => {
    const form = withMonthly(planToForm(plan), "60");
    expect(form.yearly).toBe("490.00");
  });
});

describe("iSell checks per day", () => {
  const plan = { ...emptyPlanForm(), code: "team", name: "Team", monthly: "10" };

  it("is sent as a number, left out of a new plan when blank, and sent as null to clear it on update", () => {
    const created = buildCreateInput({ ...plan, isellDaily: "800" });
    expect(created.ok && created.input.allowances).toEqual({ isellDaily: 800 });
    const blank = buildCreateInput(plan);
    expect(blank.ok && blank.input.allowances).toEqual({});
    const cleared = buildUpdateInput(plan);
    expect(cleared.ok && cleared.input.allowances?.isellDaily).toBeNull();
  });

  it("refuses a figure that is not a whole number", () => {
    expect(buildCreateInput({ ...plan, isellDaily: "-1" })).toEqual({ ok: false, error: "iSell checks per day must be a whole number" });
  });
});
