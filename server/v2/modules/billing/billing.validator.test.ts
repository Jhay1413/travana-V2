import { describe, it, expect } from "vitest";
import {
  billingDetailsSchema,
  invoiceArchiveQuerySchema,
  invoiceIdParamSchema,
  invoiceListQuerySchema,
  paymentMethodIdParamSchema,
  paymentMethodSetupSchema,
  planChangeSchema,
  promoSchema,
} from "./billing.validator";

describe("planChangeSchema", () => {
  it("accepts a plan code and a monthly or yearly interval", () => {
    expect(planChangeSchema.safeParse({ body: { planCode: "growth", interval: "month" } }).success).toBe(true);
    expect(planChangeSchema.safeParse({ body: { planCode: "growth", interval: "year" } }).success).toBe(true);
  });

  it("refuses a missing plan, an empty plan, an unknown interval and a missing interval", () => {
    for (const body of [{ interval: "month" }, { planCode: "", interval: "month" }, { planCode: "growth", interval: "week" }, { planCode: "growth" }]) {
      expect(planChangeSchema.safeParse({ body }).success, JSON.stringify(body)).toBe(false);
    }
  });
});

describe("paymentMethodSetupSchema / paymentMethodIdParamSchema", () => {
  it("setup takes card or bacs_debit only", () => {
    expect(paymentMethodSetupSchema.safeParse({ body: { type: "card" } }).success).toBe(true);
    expect(paymentMethodSetupSchema.safeParse({ body: { type: "bacs_debit" } }).success).toBe(true);
    expect(paymentMethodSetupSchema.safeParse({ body: { type: "sepa_debit" } }).success).toBe(false);
    expect(paymentMethodSetupSchema.safeParse({ body: {} }).success).toBe(false);
  });

  it("the id must look like a Stripe payment method id", () => {
    expect(paymentMethodIdParamSchema.safeParse({ params: { id: "pm_1Abc23" } }).success).toBe(true);
    for (const id of ["", "card_1", "pm_", "../x", "pm_ 1"]) {
      expect(paymentMethodIdParamSchema.safeParse({ params: { id } }).success, id).toBe(false);
    }
  });
});

describe("billingDetailsSchema", () => {
  const valid = {
    companyName: "Tina Ltd", addressLine1: "1 High St", city: "Leeds", postalCode: "LS1 1AA", country: "GB",
    vatNumber: "GB123456789", invoiceEmails: ["accounts@tina.test"],
  };
  const parse = (over: Record<string, unknown>) => billingDetailsSchema.safeParse({ body: { ...valid, ...over } });

  it("accepts the minimum, optional fields and a null VAT number", () => {
    expect(parse({}).success).toBe(true);
    expect(parse({ addressLine2: null, vatNumber: null, poNumber: "PO-1" }).success).toBe(true);
    expect(parse({ vatNumber: "" }).success).toBe(true);
    expect(billingDetailsSchema.safeParse({ body: { ...valid, country: undefined } }).success).toBe(true);
  });

  it("UK VAT must be GB and 9 or 12 digits (spaces and case are forgiven)", () => {
    for (const vatNumber of ["GB123456789", "GB123456789012", "gb 123 4567 89"]) expect(parse({ vatNumber }).success, vatNumber).toBe(true);
    for (const vatNumber of ["123456789", "GB12345678", "GB1234567890", "GB12345678901", "GBABCDEFGHI"]) expect(parse({ vatNumber }).success, vatNumber).toBe(false);
  });

  it("needs one to five valid invoice emails", () => {
    expect(parse({ invoiceEmails: [] }).success).toBe(false);
    expect(parse({ invoiceEmails: ["not-an-email"] }).success).toBe(false);
    expect(parse({ invoiceEmails: ["a@x.test", "b@x.test", "c@x.test", "d@x.test", "e@x.test"] }).success).toBe(true);
    expect(parse({ invoiceEmails: ["a@x.test", "b@x.test", "c@x.test", "d@x.test", "e@x.test", "f@x.test"] }).success).toBe(false);
  });

  it("needs the company, first address line, city and postcode, and a two-letter country", () => {
    for (const key of ["companyName", "addressLine1", "city", "postalCode"]) expect(parse({ [key]: "  " }).success, key).toBe(false);
    expect(parse({ country: "GBR" }).success).toBe(false);
    expect(parse({ country: "G1" }).success).toBe(false);
    expect(parse({ postalCode: "x".repeat(17) }).success).toBe(false);
  });
});

describe("promoSchema", () => {
  it("needs a non-blank code", () => {
    expect(promoSchema.safeParse({ body: { code: "SAVE10" } }).success).toBe(true);
    expect(promoSchema.safeParse({ body: { code: "   " } }).success).toBe(false);
    expect(promoSchema.safeParse({ body: {} }).success).toBe(false);
  });
});

describe("invoiceListQuerySchema", () => {
  it("accepts no year, and a numeric year string (coerced)", () => {
    expect(invoiceListQuerySchema.parse({ query: {} }).query.year).toBeUndefined();
    expect(invoiceListQuerySchema.parse({ query: { year: "2026" } }).query.year).toBe(2026);
  });

  it("rejects a non-number, a fraction and years out of range", () => {
    for (const year of ["abc", "2026.5", "1999", "2101"]) {
      expect(invoiceListQuerySchema.safeParse({ query: { year } }).success, year).toBe(false);
    }
  });

  it("the archive uses the same rules", () => {
    expect(invoiceArchiveQuerySchema.safeParse({ query: { year: "2025" } }).success).toBe(true);
    expect(invoiceArchiveQuerySchema.safeParse({ query: { year: "nope" } }).success).toBe(false);
  });
});

describe("invoiceIdParamSchema", () => {
  it("accepts a UUID", () => {
    expect(invoiceIdParamSchema.safeParse({ params: { id: "3f2b8a9e-6c1d-4f7a-9b2e-1a2b3c4d5e6f" } }).success).toBe(true);
  });

  it("refuses anything else, so a Stripe id or junk never reaches a query", () => {
    for (const id of ["in_123", "", "../../etc", "1"]) {
      expect(invoiceIdParamSchema.safeParse({ params: { id } }).success, id).toBe(false);
    }
  });
});
