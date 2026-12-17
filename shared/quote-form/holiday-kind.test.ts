import { describe, it, expect } from "vitest";
import { holidayKindFromName, normaliseHolidayTypeName } from "./holiday-kind";

describe("holidayKindFromName", () => {
  it("matches the lookup names the form uses", () => {
    expect(holidayKindFromName("Hot Tub Break")).toBe("hot-tub");
    expect(holidayKindFromName("Cruise Package")).toBe("cruise");
    expect(holidayKindFromName("  hotel   ONLY ")).toBe("hotel-only");
    expect(holidayKindFromName("Flight Only")).toBe("flight-only");
    expect(holidayKindFromName("Package Holiday")).toBe("package");
    expect(holidayKindFromName(undefined)).toBe("package");
  });
});

describe("normaliseHolidayTypeName", () => {
  it("trims, lower-cases and collapses whitespace", () => {
    expect(normaliseHolidayTypeName("  Flight   Only ")).toBe("flight only");
    expect(normaliseHolidayTypeName(null)).toBe("");
  });
});
