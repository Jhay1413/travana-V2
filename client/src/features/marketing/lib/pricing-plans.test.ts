import { describe, expect, it } from "vitest";
import { COMPARE_ROWS, NOT_INCLUDED, PLANS, formatPlanPrice } from "./pricing-plans";

describe("pricing plans", () => {
  it("has three plans at the design's prices", () => {
    expect(PLANS.map((plan) => plan.name)).toEqual(["Single Agent", "Agency", "Agency Platinum"]);
    expect(PLANS.map((plan) => formatPlanPrice(plan))).toEqual(["£69", "£169", "£199"]);
  });

  it("flags only Agency as most popular", () => {
    expect(PLANS.filter((plan) => plan.mostPopular).map((plan) => plan.id)).toEqual(["agency"]);
  });

  it("gives every plan the Hub line", () => {
    for (const plan of PLANS) {
      expect(plan.features.some((feature) => feature.kind === "hub")).toBe(true);
    }
  });

  it("has one compare cell per plan in every row", () => {
    expect(COMPARE_ROWS).toHaveLength(16);
    for (const row of COMPARE_ROWS) {
      expect(row.cells).toHaveLength(PLANS.length);
    }
  });

  it("only gives Platinum the AI assistant and multi-branch reporting", () => {
    for (const feature of ["Travana AI drafting assistant", "Multi-branch reporting"]) {
      const row = COMPARE_ROWS.find((r) => r.feature === feature);
      expect(row?.cells).toEqual([NOT_INCLUDED, NOT_INCLUDED, "✓"]);
    }
  });
});
