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
        branchLimit: null, allowances: {}, features: { isellCheck: true }, isPublic: true, sortOrder: 0,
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
    seatLimit: 10, branchLimit: null, allowances: { smsMonthly: 500 }, features: null, isPublic: false, isActive: true,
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
        allowances: { smsMonthly: 500 }, features: { isellCheck: true }, isPublic: false, sortOrder: 10,
      },
    });
    expect(r.ok && "code" in r.input).toBe(false);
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
