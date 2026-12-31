import { describe, expect, it } from "vitest";
import { createCommissionMark, createSavedCommissionGuard, mayAutoCalculateCommission } from "./isell-commission-mark";

describe("commission mark", () => {
  it("auto-calculation is allowed until a fill sets the mark", () => {
    const mark = createCommissionMark();
    expect(mayAutoCalculateCommission(mark)).toBe(true);
    mark.set();
    expect(mayAutoCalculateCommission(mark)).toBe(false);
  });

  it("a late operator-list load (programmatic changes, no staff edit) keeps iSell's Profit", () => {
    const mark = createCommissionMark();
    mark.set();
    // the effect re-runs when the operator list arrives: it asks, and is told no; programmatic setValue calls carry no type
    expect(mayAutoCalculateCommission(mark)).toBe(false);
    expect(mark.onFieldChange("tourOperatorId", undefined)).toBe(false);
    expect(mark.onFieldChange("commission", undefined)).toBe(false);
    expect(mayAutoCalculateCommission(mark)).toBe(false);
  });

  it.each(["commission", "price"])("staff editing %s by hand resumes auto-calculation", (field) => {
    const mark = createCommissionMark();
    mark.set();
    expect(mark.onFieldChange(field, "change")).toBe(true);
    expect(mayAutoCalculateCommission(mark)).toBe(true);
  });

  it.each(["tourOperatorId", "packageType"])("staff picking %s by hand (needed for what iSell could not match) keeps iSell's Profit", (field) => {
    const mark = createCommissionMark();
    mark.set();
    expect(mark.onFieldChange(field, "change")).toBe(false);
    expect(mayAutoCalculateCommission(mark)).toBe(false);
  });

  it("staff editing an unrelated field keeps the mark", () => {
    const mark = createCommissionMark();
    mark.set();
    expect(mark.onFieldChange("roomType", "change")).toBe(false);
    expect(mayAutoCalculateCommission(mark)).toBe(false);
  });
});

describe("createSavedCommissionGuard (opening a saved booking keeps its commission)", () => {
  const loaded = { tourOperatorId: "op", price: 2400, discount: 0, serviceCharge: 0 };

  it("does not let the auto-calculation run while the operator, price, discount and service charge are as loaded", () => {
    const guard = createSavedCommissionGuard(loaded);
    expect(guard({ ...loaded })).toBe(false);
    expect(guard({ ...loaded })).toBe(false);
  });

  it.each([
    ["price", { price: 2500 }],
    ["operator", { tourOperatorId: "other" }],
    ["discount", { discount: 10 }],
    ["service charge", { serviceCharge: 10 }],
  ])("opens once the %s changes, and stays open when it is put back", (_name, change) => {
    const guard = createSavedCommissionGuard(loaded);
    expect(guard({ ...loaded, ...change })).toBe(true);
    expect(guard({ ...loaded })).toBe(true);
  });

  it("a new booking is never held back", () => {
    expect(createSavedCommissionGuard(null)(loaded)).toBe(true);
  });
});
