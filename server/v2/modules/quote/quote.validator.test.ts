import { describe, it, expect } from "vitest";
import { parseFreeQuoteBoardFilters, freeQuotesQueryValidator, freeQuoteIdValidator, freeQuoteStatusCountsValidator, recentEngagementQueryValidator, setAcceptedValidator, detachQuoteTagValidator } from "./quote.validator";

describe("freeQuotesQueryValidator", () => {
  it.each(["not_generated", "draft", "scheduled", "posted"])("accepts socialStatus %s", (socialStatus) => {
    expect(freeQuotesQueryValidator.safeParse({ query: { socialStatus } }).success).toBe(true);
  });

  it("rejects an unknown socialStatus", () => {
    expect(freeQuotesQueryValidator.safeParse({ query: { socialStatus: "bogus" } }).success).toBe(false);
  });

  it("accepts a missing socialStatus and keeps unrelated params", () => {
    const r = freeQuotesQueryValidator.safeParse({ query: { page: "2", search: "rome" } });
    expect(r.success).toBe(true);
    if (r.success) expect(r.data.query).toMatchObject({ page: "2", search: "rome" });
  });
});

describe("freeQuoteStatusCountsValidator", () => {
  it("accepts search plus tags as a string or an array", () => {
    expect(freeQuoteStatusCountsValidator.safeParse({ query: { search: "a", tags: "x,y" } }).success).toBe(true);
    expect(freeQuoteStatusCountsValidator.safeParse({ query: { tags: ["x", "y"] } }).success).toBe(true);
    expect(freeQuoteStatusCountsValidator.safeParse({ query: {} }).success).toBe(true);
  });

  it("rejects non-string tags", () => {
    expect(freeQuoteStatusCountsValidator.safeParse({ query: { tags: [1] } }).success).toBe(false);
  });
});

describe("recentEngagementQueryValidator", () => {
  const parse = (query: Record<string, unknown>) => recentEngagementQueryValidator.safeParse({ query });

  it("accepts no params, and the documented mine/period values", () => {
    expect(parse({}).success).toBe(true);
    expect(parse({ limit: "10", mine: "true", period: "week" }).success).toBe(true);
    for (const period of ["today", "yesterday", "week", "all"]) {
      expect(parse({ period }).success).toBe(true);
    }
    expect(parse({ mine: "false" }).success).toBe(true);
  });

  it("rejects unknown period or mine values", () => {
    expect(parse({ period: "month" }).success).toBe(false);
    expect(parse({ mine: "yes" }).success).toBe(false);
  });
});

describe("setAcceptedValidator", () => {
  const id = "3f2b8c1e-5d4a-4e6b-9c7d-1a2b3c4d5e6f";

  it.each([true, false])("accepts accepted=%s", (accepted) => {
    expect(setAcceptedValidator.safeParse({ params: { id }, body: { accepted } }).success).toBe(true);
  });

  it("rejects a missing or non-boolean accepted", () => {
    expect(setAcceptedValidator.safeParse({ params: { id }, body: {} }).success).toBe(false);
    expect(setAcceptedValidator.safeParse({ params: { id }, body: { accepted: "true" } }).success).toBe(false);
    expect(setAcceptedValidator.safeParse({ params: { id }, body: { accepted: 1 } }).success).toBe(false);
  });

  it("rejects extra body keys and a non-uuid id", () => {
    expect(setAcceptedValidator.safeParse({ params: { id }, body: { accepted: true, extra: 1 } }).success).toBe(false);
    expect(setAcceptedValidator.safeParse({ params: { id: "nope" }, body: { accepted: true } }).success).toBe(false);
  });
});

describe("detachQuoteTagValidator", () => {
  const id = "11111111-1111-4111-8111-111111111111";
  const tagId = "22222222-2222-4222-8222-222222222222";

  it("accepts a quote id and a tag id that are uuids", () => {
    expect(detachQuoteTagValidator.safeParse({ params: { id, tagId } }).success).toBe(true);
  });

  it("rejects a malformed quote id or tag id", () => {
    expect(detachQuoteTagValidator.safeParse({ params: { id: "nope", tagId } }).success).toBe(false);
    expect(detachQuoteTagValidator.safeParse({ params: { id, tagId: "nope" } }).success).toBe(false);
  });
});

describe("freeQuoteIdValidator", () => {
  it("accepts a uuid and rejects anything else", () => {
    expect(freeQuoteIdValidator.safeParse({ params: { id: "3f1c2b4e-5a6d-4e8f-9a0b-1c2d3e4f5a6b" } }).success).toBe(true);
    expect(freeQuoteIdValidator.safeParse({ params: { id: "status-counts" } }).success).toBe(false);
  });
});

describe("board filters on the free-quote query", () => {
  const ok = (query: Record<string, unknown>) => freeQuotesQueryValidator.safeParse({ query }).success;

  it("accepts known types, destinations and featured", () => {
    expect(ok({ types: "med,other,cruise", dests: "Majorca", featured: "true" })).toBe(true);
  });

  it("rejects an unknown type or a bad featured value", () => {
    expect(ok({ types: "med,mars" })).toBe(false);
    expect(ok({ featured: "yes" })).toBe(false);
  });

  it("parses escaped commas, repeats and blanks", () => {
    expect(parseFreeQuoteBoardFilters({ types: "med,usa,med", dests: "Majorca\\, Alcudia,, Rome ", featured: "true" })).toEqual({
      types: ["med", "usa"],
      dests: ["Majorca, Alcudia", "Rome"],
      featured: true,
    });
  });

  it("defaults to no board filters", () => {
    expect(parseFreeQuoteBoardFilters({})).toEqual({ types: [], dests: [], featured: false });
  });
});
