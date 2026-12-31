import { describe, expect, it } from "vitest";
import { PAGE_SIZE, listQueryParams } from "./balances.api";

describe("listQueryParams", () => {
  it("sends the filter, page and page size, and nothing for an empty agent, search or shop", () => {
    expect(listQueryParams({ filter: "all", agentId: null, q: "   ", dueFrom: null, dueTo: null, page: 1 })).toEqual({ filter: "all", page: 1, pageSize: PAGE_SIZE });
  });

  it("sends whichever end of the due date range is set", () => {
    const base = { filter: "all" as const, agentId: null, q: "", page: 1 };
    expect(listQueryParams({ ...base, dueFrom: "2027-03-01", dueTo: null })).toEqual({ filter: "all", page: 1, pageSize: PAGE_SIZE, dueFrom: "2027-03-01" });
    expect(listQueryParams({ ...base, dueFrom: null, dueTo: "2027-03-31" })).toEqual({ filter: "all", page: 1, pageSize: PAGE_SIZE, dueTo: "2027-03-31" });
  });

  it("trims the search and sends the agent and shop when picked", () => {
    expect(listQueryParams({ filter: "overdue", agentId: "u1", q: " lowe ", dueFrom: null, dueTo: null, branchId: "b1", page: 3 })).toEqual({
      filter: "overdue",
      page: 3,
      pageSize: PAGE_SIZE,
      agentId: "u1",
      q: "lowe",
      branchId: "b1",
    });
  });
});
