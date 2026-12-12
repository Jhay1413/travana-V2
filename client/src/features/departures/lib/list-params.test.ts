import { describe, expect, it } from "vitest";
import { balancesQueryParams, normalizeQuery, pageAfterRefetch, PAGE_SIZE, SEARCH_MAX_LENGTH, shouldResyncPage, ticketsQueryParams } from "./list-params";

describe("ticketsQueryParams", () => {
  it("sends show, page and page size; no search, operator or shop when they are empty / all", () => {
    expect(ticketsQueryParams({ show: "todo", q: "   ", operator: "all", page: 1 })).toEqual({ show: "todo", page: 1, pageSize: PAGE_SIZE });
  });

  it("trims the search, and sends the operator and the shop when picked", () => {
    expect(ticketsQueryParams({ show: "done", q: "  crete ", operator: "TUI", page: 3, branchId: "b1" })).toEqual({
      show: "done", page: 3, pageSize: PAGE_SIZE, q: "crete", operator: "TUI", branchId: "b1",
    });
  });

  it("never sends a search longer than the server accepts", () => {
    const sent = ticketsQueryParams({ show: "all", q: "x".repeat(300), operator: "all", page: 1 }).q;
    expect(String(sent)).toHaveLength(SEARCH_MAX_LENGTH);
  });
});

describe("balancesQueryParams", () => {
  it("uses supplier instead of operator", () => {
    expect(balancesQueryParams({ show: "unpaid", q: "", supplier: "Jet2", page: 2 })).toEqual({
      show: "unpaid", page: 2, pageSize: PAGE_SIZE, supplier: "Jet2",
    });
    expect(balancesQueryParams({ show: "paid", q: "", supplier: "all", page: 1 })).not.toHaveProperty("supplier");
  });
});

describe("normalizeQuery", () => {
  it("trims and caps the search", () => {
    expect(normalizeQuery("  crete ")).toBe("crete");
    expect(normalizeQuery(" " + "x".repeat(300))).toHaveLength(SEARCH_MAX_LENGTH);
  });
});

describe("shouldResyncPage", () => {
  it("waits for the counts to settle", () => {
    expect(shouldResyncPage(null, "shop-1", false)).toBe(false);
  });
  it("fires once per scope, never again for the same one", () => {
    expect(shouldResyncPage(null, "shop-1", true)).toBe(true);
    expect(shouldResyncPage("shop-1", "shop-1", true)).toBe(false);
  });
  it("fires again when the shop changes", () => {
    expect(shouldResyncPage("shop-1", "shop-2", true)).toBe(true);
  });
});

describe("pageAfterRefetch", () => {
  it("keeps the page while the list still reaches it", () => {
    expect(pageAfterRefetch(2, PAGE_SIZE + 1)).toBe(2);
  });
  it("steps back to the last page when a tick moved the last row away", () => {
    expect(pageAfterRefetch(2, PAGE_SIZE)).toBe(1);
    expect(pageAfterRefetch(5, PAGE_SIZE * 2)).toBe(2);
  });
  it("is page 1 for an empty list", () => {
    expect(pageAfterRefetch(3, 0)).toBe(1);
  });
});
