import { describe, expect, it } from "vitest";
import { lodgeCodeKey, lodgeNameCandidates, matchLodge, mostlyHotTub } from "./isell-import.lodge";
import type { LodgeCandidateRow } from "./isell-import.types";

const row = (over: Partial<LodgeCandidateRow>): LodgeCandidateRow => ({
  lodgeId: "l-1",
  lodgeName: "Test Lodge Lumiere",
  lodgeCode: "LP10001",
  parkId: "p-1",
  parkName: "Testfield Luxury Lodges",
  parkLocation: null,
  parkCity: null,
  parkCounty: null,
  createdAt: new Date("2025-01-01T00:00:00Z"),
  ...over,
});

describe("lodgeCodeKey", () => {
  it("ignores a Ref: prefix, case and spaces", () => {
    expect(lodgeCodeKey("LP10001")).toBe("lp10001");
    expect(lodgeCodeKey("Ref: LP10001")).toBe("lp10001");
    expect(lodgeCodeKey(" ref:lp 10001 ")).toBe("lp10001");
    expect(lodgeCodeKey(null)).toBe("");
  });
});

describe("lodgeNameCandidates", () => {
  it("is the accommodation name then the room type, once each, spacing and case ignored", () => {
    expect(lodgeNameCandidates("Test  Lodge Lumiere", "test lodge lumiere")).toEqual(["test lodge lumiere"]);
    expect(lodgeNameCandidates("Test Lodge", "Lodge Two")).toEqual(["test lodge", "lodge two"]);
    expect(lodgeNameCandidates(null, null)).toEqual([]);
  });
});

describe("matchLodge", () => {
  it("is null with no rows, or when no row's park mentions the resort", () => {
    expect(matchLodge([], "Testfield")).toBeNull();
    expect(matchLodge([row({ parkName: "Wold View Country Park" })], "Testfield")).toBeNull();
  });

  it("matches the resort in the park's name, location, city or county, ignoring case", () => {
    for (const park of [{ parkName: "TESTFIELD Lodges" }, { parkName: "Other", parkLocation: "near Testfield" }, { parkName: "Other", parkCity: "Testfield" }, { parkName: "Other", parkCounty: "testfield shire" }]) {
      expect(matchLodge([row(park)], "Testfield")).toMatchObject({ state: "matched", lodgeId: "l-1" });
    }
  });

  it("excludes a same-named lodge at another park (the Wold View case)", () => {
    const rows = [row({ lodgeId: "l-ok" }), row({ lodgeId: "l-other", lodgeCode: "LP99999", parkId: "p-2", parkName: "Wold View Country Park" })];
    expect(matchLodge(rows, "Testfield")).toEqual({ state: "matched", lodgeId: "l-ok", parkId: "p-1" });
  });

  it("collapses duplicate rows of one lodge (same code after stripping Ref:) and picks the row whose code has no prefix", () => {
    const rows = [row({ lodgeId: "l-dup", lodgeCode: "Ref: LP10001" }), row({ lodgeId: "l-real", lodgeCode: "LP10001" })];
    expect(matchLodge(rows, "Testfield")).toEqual({ state: "matched", lodgeId: "l-real", parkId: "p-1" });
  });

  it("among equal duplicates takes the oldest", () => {
    const rows = [row({ lodgeId: "l-new", createdAt: new Date("2026-01-01T00:00:00Z") }), row({ lodgeId: "l-old", createdAt: new Date("2024-01-01T00:00:00Z") })];
    expect(matchLodge(rows, "Testfield")).toMatchObject({ lodgeId: "l-old" });
  });

  it("different codes in the same place are ambiguous (the staff pick)", () => {
    expect(matchLodge([row({ lodgeId: "a", lodgeCode: "LP1" }), row({ lodgeId: "b", lodgeCode: "LP2" })], "Testfield")).toEqual({ state: "ambiguous" });
  });

  it("rows without a code can only match when there is exactly one", () => {
    expect(matchLodge([row({ lodgeCode: null })], "Testfield")).toMatchObject({ state: "matched" });
    expect(matchLodge([row({ lodgeId: "a", lodgeCode: null }), row({ lodgeId: "b", lodgeCode: null })], "Testfield")).toEqual({ state: "ambiguous" });
  });

  it("without iSell's resort a name alone never matches (the staff pick)", () => {
    expect(matchLodge([row({})], null)).toBeNull();
    expect(matchLodge([row({})], "   ")).toBeNull();
    expect(matchLodge([row({ lodgeCode: "A" }), row({ lodgeCode: "B", lodgeId: "x" })], "")).toBeNull();
  });
});

describe("mostlyHotTub (the operator-history suggestion)", () => {
  it("needs at least 3 bookings and at least 80% hot tub", () => {
    expect(mostlyHotTub({ total: 2, hotTub: 2 })).toBe(false);
    expect(mostlyHotTub({ total: 3, hotTub: 3 })).toBe(true);
    expect(mostlyHotTub({ total: 5, hotTub: 4 })).toBe(true);
    expect(mostlyHotTub({ total: 6, hotTub: 4 })).toBe(false);
    expect(mostlyHotTub({ total: 0, hotTub: 0 })).toBe(false);
  });
});
