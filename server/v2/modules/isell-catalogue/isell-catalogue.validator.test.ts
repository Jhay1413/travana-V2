import { describe, expect, it } from "vitest";
import { pendingCatalogueSchema } from "./isell-catalogue.validator";

const D = "11111111-1111-4111-8111-111111111111";
const C = "22222222-2222-4222-8222-222222222222";
const R = "33333333-3333-4333-8333-333333333333";

describe("pendingCatalogueSchema", () => {
  it("accepts a resort, a hotel under it and a room type", () => {
    const list = [
      { token: "r1", kind: "resort", name: "Test Bay", destinationId: D, countryId: C },
      { token: "h1", kind: "hotel", name: "Hotel Test Sol", destinationId: D, countryId: C, resortToken: "r1" },
      { token: "t1", kind: "roomType", name: "Double" },
    ];
    expect(pendingCatalogueSchema.safeParse(list).success).toBe(true);
  });
  it("a hotel under an existing resort", () => {
    expect(pendingCatalogueSchema.safeParse([{ token: "h1", kind: "hotel", name: "H", destinationId: D, countryId: C, resortId: R }]).success).toBe(true);
  });
  it("refuses names over 200 characters, empty names, bad tokens, non-uuid ids and unknown fields", () => {
    const base = { token: "h1", kind: "hotel", name: "H", destinationId: D, countryId: C, resortId: R };
    for (const bad of [{ ...base, name: "x".repeat(201) }, { ...base, name: " " }, { ...base, token: "H 1" }, { ...base, destinationId: "nope" }, { ...base, extra: 1 }, { token: "t1", kind: "roomType", name: "x", destinationId: D }]) {
      expect(pendingCatalogueSchema.safeParse([bad]).success, JSON.stringify(bad)).toBe(false);
    }
  });
  it("a hotel needs exactly one resort reference, a resort none", () => {
    expect(pendingCatalogueSchema.safeParse([{ token: "h1", kind: "hotel", name: "H", destinationId: D, countryId: C }]).success).toBe(false);
    expect(pendingCatalogueSchema.safeParse([{ token: "h1", kind: "hotel", name: "H", destinationId: D, countryId: C, resortId: R, resortToken: "r1" }]).success).toBe(false);
    expect(pendingCatalogueSchema.safeParse([{ token: "r1", kind: "resort", name: "R", destinationId: D, countryId: C, resortId: R }]).success).toBe(false);
  });
  it("allows at most a few entries and no duplicate tokens", () => {
    const many = Array.from({ length: 11 }, (_, i) => ({ token: `t${i}`, kind: "roomType", name: `R${i}` }));
    expect(pendingCatalogueSchema.safeParse(many).success).toBe(false);
    expect(pendingCatalogueSchema.safeParse([{ token: "t1", kind: "roomType", name: "A" }, { token: "t1", kind: "roomType", name: "B" }]).success).toBe(false);
  });
});
