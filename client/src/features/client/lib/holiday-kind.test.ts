import { describe, expect, it } from "vitest";
import { holidayKind, isSingleComponentKind, KIND_COMPARE_LABEL, railKindLabels } from "./holiday-kind";

describe("holidayKind", () => {
  it("recognises Hotel Only and Flight Only, ignoring case and spacing", () => {
    expect(holidayKind("Hotel Only")).toBe("hotel-only");
    expect(holidayKind("  hotel   ONLY ")).toBe("hotel-only");
    expect(holidayKind("Flight Only")).toBe("flight-only");
    expect(holidayKind("FLIGHT only")).toBe("flight-only");
  });

  it("keeps the existing types", () => {
    expect(holidayKind("Package Holiday")).toBe("package");
    expect(holidayKind("Hot Tub Break")).toBe("hot-tub");
    expect(holidayKind("Cruise Package")).toBe("cruise");
  });

  it("treats anything unknown or empty as a package", () => {
    expect(holidayKind("Something new")).toBe("package");
    expect(holidayKind("")).toBe("package");
    expect(holidayKind(null)).toBe("package");
    expect(holidayKind(undefined)).toBe("package");
    // Only the exact names count: a longer name containing them is not the single-component type.
    expect(holidayKind("Hotel Only Deluxe")).toBe("package");
  });
});

describe("kind labels", () => {
  it("flags only the two single-component kinds", () => {
    expect(isSingleComponentKind("hotel-only")).toBe(true);
    expect(isSingleComponentKind("flight-only")).toBe(true);
    expect(isSingleComponentKind("package")).toBe(false);
    expect(isSingleComponentKind("cruise")).toBe(false);
  });

  it("gives the compare Type values", () => {
    expect(KIND_COMPARE_LABEL["hotel-only"]).toBe("Hotel only");
    expect(KIND_COMPARE_LABEL["flight-only"]).toBe("Flight only");
    expect(KIND_COMPARE_LABEL.package).toBe("Flights and hotel");
    expect(KIND_COMPARE_LABEL["hot-tub"]).toBe("Hot tub break");
    expect(KIND_COMPARE_LABEL.cruise).toBe("Cruise");
  });

  it("gives the rail badge and line only for the two new kinds", () => {
    expect(railKindLabels("hotel-only")).toEqual({ badge: "HOTEL", line: "Hotel only" });
    expect(railKindLabels("flight-only")).toEqual({ badge: "FLIGHT", line: "Flight only" });
    expect(railKindLabels("package")).toBeNull();
    expect(railKindLabels("hot-tub")).toBeNull();
    expect(railKindLabels("cruise")).toBeNull();
  });
});
