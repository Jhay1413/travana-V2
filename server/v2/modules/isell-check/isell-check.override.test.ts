import { describe, expect, it } from "vitest";
import { OVERRIDE_REASONS, commissionPence, overrideViewOf, planOverride, totalExUpsellsPence, type CurrentFigures, type IsellFigures } from "./isell-check.override";

const current = (over: Partial<CurrentFigures> = {}): CurrentFigures => ({
  salesPence: 200000,
  discountPence: 0,
  serviceChargePence: 0,
  packageCommissionPence: 20000,
  lineCommissionPence: 0,
  extrasPence: 0,
  upsellsPence: 0,
  dueDate: "2027-05-01",
  travelDate: "2027-08-01",
  isLive: true,
  ...over,
});
const isell = (over: Partial<IsellFigures> = {}): IsellFigures => ({ totalCostPence: 240000, grossTotalPence: 250000, profitPence: 30000, paymentDueDate: "2027-05-01", ...over });
const plan = (i: Partial<IsellFigures> = {}, c: Partial<CurrentFigures> = {}) => {
  const out = planOverride(isell(i), current(c));
  if (out.kind !== "plan") throw new Error(out.block);
  return out;
};

describe("the override maths", () => {
  it("makes the whole booking equal iSell: extras inside the total, line commissions inside the profit, upsells on top", () => {
    const c = current({ extrasPence: 15000, lineCommissionPence: 4000, upsellsPence: 9900, discountPence: 5000, serviceChargePence: 2500 });
    const p = plan({}, c);
    expect(p).toMatchObject({ salesPence: 225000, packageCommissionPence: 26000, totalPence: 240000, commissionPence: 30000, changed: true });
    const after = { ...c, salesPence: p.salesPence, packageCommissionPence: p.packageCommissionPence, discountPence: 0, serviceChargePence: 0 };
    expect(totalExUpsellsPence(after)).toBe(240000);
    expect(commissionPence(after)).toBe(30000);
  });

  it("current total counts discount, service charge and extras, not upsells", () => {
    expect(totalExUpsellsPence(current({ discountPence: 1000, serviceChargePence: 500, extrasPence: 2000, upsellsPence: 7000 }))).toBe(201500);
  });

  it("uses the gross total only when Total Cost was not read", () => {
    expect(plan({ totalCostPence: null }).totalPence).toBe(250000);
  });

  it("refuses when the extras add up to more than iSell shows", () => {
    expect(planOverride(isell(), current({ extrasPence: 240001 }))).toEqual({ kind: "blocked", block: "extras_exceed" });
    expect(planOverride(isell(), current({ lineCommissionPence: 30001 }))).toEqual({ kind: "blocked", block: "extras_exceed" });
    expect(planOverride(isell({ profitPence: 0 }), current({ lineCommissionPence: 1 }))).toEqual({ kind: "blocked", block: "extras_exceed" });
    expect(plan({}, { extrasPence: 240000 }).salesPence).toBe(0);
  });

  it("allows a negative package commission when iSell itself shows a loss", () => {
    expect(plan({ profitPence: -5000 }, { lineCommissionPence: 1000 }).packageCommissionPence).toBe(-6000);
  });

  it("needs a profit and a total", () => {
    expect(planOverride(isell({ profitPence: null }), current())).toEqual({ kind: "blocked", block: "no_profit" });
    expect(planOverride(isell({ totalCostPence: null, grossTotalPence: null }), current())).toEqual({ kind: "blocked", block: "no_total" });
    expect(planOverride(isell({ totalCostPence: null, grossTotalPence: 0 }), current())).toEqual({ kind: "blocked", block: "no_total" });
  });

  describe("due date", () => {
    it("takes iSell's date even when it is in the past or close to travel", () => {
      expect(plan({ paymentDueDate: "2020-01-01" }).newDueDate).toBe("2020-01-01");
      expect(plan({ paymentDueDate: "2027-07-31" }).newDueDate).toBe("2027-07-31");
      expect(plan({ paymentDueDate: "2027-08-01" }).newDueDate).toBe("2027-08-01");
    });
    it("skips a date after travel and says so", () => {
      const p = plan({ paymentDueDate: "2027-08-02" });
      expect(p.newDueDate).toBeNull();
      expect(p.dueDateNote).toContain("after the travel date");
    });
    it("leaves ours when iSell has none or it is the same", () => {
      expect(plan({ paymentDueDate: null }).newDueDate).toBeNull();
      expect(plan().newDueDate).toBeNull();
    });
    it("a date after travel on its own is not a difference", () => {
      expect(plan({ totalCostPence: 200000, profitPence: 20000, paymentDueDate: "2028-01-01" }).changed).toBe(false);
    });
  });

  it("changed: any one of total, commission or due date", () => {
    const same = { totalCostPence: 200000, profitPence: 20000 };
    expect(plan(same).changed).toBe(false);
    expect(plan({ ...same, totalCostPence: 200001 }).changed).toBe(true);
    expect(plan({ ...same, profitPence: 20001 }).changed).toBe(true);
    expect(plan({ ...same, paymentDueDate: "2027-05-02" }).changed).toBe(true);
  });
});

describe("overrideViewOf", () => {
  const latest = { id: "c1", ...isell() };

  it("gives before and after when available", () => {
    expect(overrideViewOf(latest, current({ discountPence: 100 }), true)).toEqual({
      available: true,
      checkId: "c1",
      before: { totalPence: 199900, commissionPence: 20000, dueDate: "2027-05-01", discountPence: 100, serviceChargePence: 0 },
      after: { totalPence: 240000, commissionPence: 30000, dueDate: "2027-05-01" },
      dueDateNote: null,
      block: null,
      reason: null,
    });
  });

  it.each([
    ["no_access", overrideViewOf(latest, current(), false)],
    ["not_live", overrideViewOf(latest, current({ isLive: false }), true)],
    ["no_check", overrideViewOf(null, current(), true)],
    ["no_profit", overrideViewOf({ ...latest, profitPence: null }, current(), true)],
    ["matches", overrideViewOf({ ...latest, totalCostPence: 200000, profitPence: 20000 }, current(), true)],
  ] as const)("is not available: %s", (block, view) => {
    expect(view).toMatchObject({ available: false, checkId: null, block, reason: OVERRIDE_REASONS[block] });
  });
});
