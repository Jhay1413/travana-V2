import { describe, expect, it } from "vitest";
import { normaliseHolidayTypeName } from "./holiday-type-name";

describe("normaliseHolidayTypeName", () => {
  it("trims, lower-cases and collapses whitespace", () => {
    expect(normaliseHolidayTypeName("  Hotel   Only ")).toBe("hotel only");
    expect(normaliseHolidayTypeName("FLIGHT\tONLY")).toBe("flight only");
  });
  it("handles missing values", () => {
    expect(normaliseHolidayTypeName(undefined)).toBe("");
    expect(normaliseHolidayTypeName(null)).toBe("");
  });
});
