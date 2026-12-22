import { describe, expect, it } from "vitest";
import type { PendingCatalogueEntry } from "@shared/isell-import/isell-pending-catalogue.contract";
import { pendingOptionsFor, realIdOrUndefined } from "./pending-catalogue-context";

const ENTRIES: PendingCatalogueEntry[] = [
  { token: "r1", kind: "resort", name: "Test Bay", destinationId: "d", countryId: "c" },
  { token: "h1", kind: "hotel", name: "Hotel Test Sol", destinationId: "d", countryId: "c", resortToken: "r1" },
  { token: "t1", kind: "roomType", name: "Double or Twin Standard" },
];

describe("pendingOptionsFor", () => {
  it("shows a pending value as '<name> · New — added when you save', for the right kind of picker", () => {
    expect(pendingOptionsFor(ENTRIES, "hotel", "new:h1")).toEqual([{ value: "new:h1", label: "Hotel Test Sol · New — added when you save" }]);
    expect(pendingOptionsFor(ENTRIES, "resort", "new:r1")).toEqual([{ value: "new:r1", label: "Test Bay · New — added when you save" }]);
    expect(pendingOptionsFor(ENTRIES, "roomType", "new:t1")[0].label).toBe("Double or Twin Standard · New — added when you save");
  });
  it("adds nothing for a real pick (the proposal is dropped), another kind, an unknown token or an empty value", () => {
    expect(pendingOptionsFor(ENTRIES, "hotel", "3f2c1e0a-0000-4000-8000-000000000000")).toEqual([]);
    expect(pendingOptionsFor(ENTRIES, "hotel", "new:r1")).toEqual([]);
    expect(pendingOptionsFor(ENTRIES, "hotel", "new:zzz")).toEqual([]);
    expect(pendingOptionsFor(ENTRIES, "hotel", "")).toEqual([]);
    expect(pendingOptionsFor([], "hotel", "new:h1")).toEqual([]);
  });
});

describe("realIdOrUndefined", () => {
  it("never lets a pending id into a request", () => {
    expect(realIdOrUndefined("new:r1")).toBeUndefined();
    expect(realIdOrUndefined("")).toBeUndefined();
    expect(realIdOrUndefined(undefined)).toBeUndefined();
    expect(realIdOrUndefined("abc")).toBe("abc");
  });
});
