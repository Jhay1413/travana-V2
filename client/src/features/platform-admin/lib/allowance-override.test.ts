import { describe, expect, it } from "vitest";
import { allowanceSourceLabel, followPlanHint, parseOverrideInput } from "./allowance-override";

describe("allowance override field", () => {
  it("reads empty as follow the plan, not as zero", () => {
    expect(parseOverrideInput("")).toBeNull();
    expect(parseOverrideInput("   ")).toBeNull();
    expect(parseOverrideInput("0")).toBe(0);
    expect(parseOverrideInput("1,500")).toBe(1500);
  });

  it("rejects negatives, fractions, words and figures too big to store", () => {
    for (const raw of ["-1", "1.5", "ten", "2147483648"]) expect(parseOverrideInput(raw)).toBe("invalid");
  });

  it("shows the plan's figure as the hint and names where the allowance comes from", () => {
    expect(followPlanHint(1500, "100")).toBe("Follow plan (1,500)");
    expect(followPlanHint(null, "no limit")).toBe("Follow plan (no limit)");
    expect(allowanceSourceLabel(50, 500)).toBe("Agency override");
    expect(allowanceSourceLabel(null, 500)).toBe("From plan");
    expect(allowanceSourceLabel(null, null)).toBe("Plan sets none");
  });
});
