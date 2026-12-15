import { describe, it, expect } from "vitest";
import { changesQuery } from "./catalogue-changes.api";

const base = { tableKey: "", action: "" as const, orgId: "", dateFrom: "", dateTo: "", search: "", page: 1 };

describe("changesQuery", () => {
  it("always sends page and size", () => {
    expect(changesQuery(base)).toBe("page=1&pageSize=25");
  });
  it("sends only the filters that are set, trimming the search", () => {
    const q = new URLSearchParams(changesQuery({ ...base, tableKey: "resorts", action: "create", dateFrom: "2026-12-01", search: "  Sol  ", page: 2 }));
    expect(q.get("tableKey")).toBe("resorts");
    expect(q.get("action")).toBe("create");
    expect(q.get("dateFrom")).toBe("2026-12-01");
    expect(q.get("search")).toBe("Sol");
    expect(q.get("page")).toBe("2");
    expect(q.has("orgId")).toBe(false);
  });
});
