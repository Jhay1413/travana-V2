import { describe, it, expect } from "vitest";
import { createdQuoteId } from "./created-quote-id";

describe("createdQuoteId", () => {
  it("reads the id from the single `quote` of a create-deal response", () => {
    expect(createdQuoteId({ quote: { id: "q-1" } })).toBe("q-1");
  });

  it("prefers `quote` over the first entry of a `quotes` list", () => {
    expect(createdQuoteId({ quote: { id: "q-1" }, quotes: [{ id: "q-2" }] })).toBe("q-1");
  });

  it("falls back to the first quote of a `quotes` list", () => {
    expect(createdQuoteId({ quotes: [{ id: "q-2" }] })).toBe("q-2");
  });

  it("is undefined when the response has no quote", () => {
    expect(createdQuoteId({ quote: null, quotes: [] })).toBeUndefined();
    expect(createdQuoteId({})).toBeUndefined();
    expect(createdQuoteId(undefined)).toBeUndefined();
  });
});
