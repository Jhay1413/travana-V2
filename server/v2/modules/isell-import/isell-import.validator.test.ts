import { describe, expect, it } from "vitest";
import { createIsellImportValidator, previewIsellImportValidator, rememberIsellOperatorValidator, isellImportIdValidator, resolveIsellImportValidator } from "./isell-import.validator";

const ID = "7d9f6a52-3a8e-4f0c-9d1b-0c2f5b1a1e11";
const OK_UUID = "11111111-1111-4111-8111-111111111111";

describe("create validator", () => {
  it("accepts a typed HAY in any case or spacing (the service normalises it)", () => {
    for (const hays_ref of ["HAY-1000001", "hay 1000001", " hay1000001 "]) expect(createIsellImportValidator.safeParse({ body: { hays_ref } }).success).toBe(true);
  });
  it("refuses a missing, blank or very long reference and unknown fields", () => {
    for (const body of [{}, { hays_ref: "" }, { hays_ref: "   " }, { hays_ref: "x".repeat(41) }, { hays_ref: "HAY-1000001", orgId: "other" }, { hays_ref: 5 }]) {
      expect(createIsellImportValidator.safeParse({ body }).success, JSON.stringify(body)).toBe(false);
    }
  });
});

describe("id validator", () => {
  it("needs a uuid", () => {
    expect(isellImportIdValidator.safeParse({ params: { id: ID } }).success).toBe(true);
    expect(isellImportIdValidator.safeParse({ params: { id: "abc" } }).success).toBe(false);
  });
});

describe("resolve validator", () => {
  const parse = (body: unknown) => resolveIsellImportValidator.safeParse({ params: { id: ID }, body });
  it("accepts every choice the check screen offers", () => {
    expect(
      parse({
        clientId: OK_UUID,
        leadIndex: 1,
        leadPhone: "07700 900001",
        leadFirstName: "Test",
        leadLastName: "Customer",
        supplierRef: "ABC123",
        holidayTypeId: OK_UUID,
        tourOperatorId: OK_UUID,
        accommodationId: OK_UUID,
        boardBasisId: OK_UUID,
        airportIds: { LGW: OK_UUID },
        childAges: [4, 9],
        confirmElements: true,
      }).success,
    ).toBe(true);
    expect(parse({ createClient: true }).success).toBe(true);
    expect(parse({}).success).toBe(true);
  });
  it("refuses bad ids, ages, airport codes, unknown fields (no way to set money or ownership) and a double client answer", () => {
    for (const body of [
      { clientId: "abc" },
      { childAges: [18] },
      { childAges: [-1] },
      { airportIds: { LONDON: OK_UUID } },
      { airportIds: { LGW: "abc" } },
      { leadIndex: -1 },
      { salesPrice: 1 },
      { orgId: OK_UUID },
      { userId: "someone" },
      { clientId: OK_UUID, createClient: true },
      { confirmElements: "yes" },
    ]) {
      expect(parse(body).success, JSON.stringify(body)).toBe(false);
    }
  });
});

describe("preview validator", () => {
  it("takes the typed HAY like a create does", () => {
    expect(previewIsellImportValidator.safeParse({ body: { hays_ref: "hay 1000001" } }).success).toBe(true);
  });
  it("refuses a blank or missing HAY and unknown fields", () => {
    for (const body of [{}, { hays_ref: "  " }, { hays_ref: "HAY-1000001", orgId: "x" }]) expect(previewIsellImportValidator.safeParse({ body }).success).toBe(false);
  });
});

describe("remember operator validator", () => {
  const parse = (body: unknown) => rememberIsellOperatorValidator.safeParse({ body });
  it("takes the iSell supplier text and an operator id", () => {
    expect(parse({ supplierText: "Easyjet Holidays Limited", tourOperatorId: OK_UUID }).success).toBe(true);
  });
  it("refuses a blank or very long text, a non-uuid operator, and any other field (the agency never comes from the body)", () => {
    for (const body of [{}, { supplierText: " ", tourOperatorId: OK_UUID }, { supplierText: "x".repeat(201), tourOperatorId: OK_UUID }, { supplierText: "A", tourOperatorId: "nope" }, { supplierText: "A", tourOperatorId: OK_UUID, orgId: "x" }]) {
      expect(parse(body).success, JSON.stringify(body)).toBe(false);
    }
  });
});
