import { describe, expect, it } from "vitest";
import { defaultPortalPin, isGuessableNewPin, matchesDefaultPortalPin } from "./portal-default-pin";

describe("defaultPortalPin", () => {
  it("is the last 4 digits, identical for 07, +44 and 0044 forms", () => {
    expect(defaultPortalPin("07123 456789")).toBe("6789");
    expect(defaultPortalPin("+44 7123 456789")).toBe("6789");
    expect(defaultPortalPin("0044 7123 456789")).toBe("6789");
    expect(defaultPortalPin("+44 (0) 7123 456789")).toBe("6789");
  });

  it("reads the last 4 digits of a legacy-format number", () => {
    expect(defaultPortalPin("123-4567")).toBe("4567");
  });

  it("falls back to 1234 for empty, missing or too-short numbers", () => {
    for (const v of [null, undefined, "", "   ", "n/a", "12", "+4"]) expect(defaultPortalPin(v)).toBe("1234");
  });
});

describe("matchesDefaultPortalPin", () => {
  it("matches only the exact default", () => {
    expect(matchesDefaultPortalPin("6789", "07123456789")).toBe(true);
    expect(matchesDefaultPortalPin("6788", "07123456789")).toBe(false);
    expect(matchesDefaultPortalPin("1234", "07123456789")).toBe(false);
    expect(matchesDefaultPortalPin("1234", null)).toBe(true);
    expect(matchesDefaultPortalPin("123", null)).toBe(false);
    expect(matchesDefaultPortalPin("12345", null)).toBe(false);
  });
});

describe("isGuessableNewPin", () => {
  it("refuses 1234 and the client's own last 4 only", () => {
    expect(isGuessableNewPin("1234", "07123456789")).toBe(true);
    expect(isGuessableNewPin("6789", "07123456789")).toBe(true);
    expect(isGuessableNewPin("9876", "07123456789")).toBe(false);
    expect(isGuessableNewPin("6789", null)).toBe(false);
  });
});
