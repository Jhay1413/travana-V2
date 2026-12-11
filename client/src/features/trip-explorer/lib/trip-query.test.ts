import { describe, expect, it } from "vitest";
import { EMPTY_TRIP_FILTERS, type TripFilters } from "@shared/trip-explorer/trip-explorer.contract";
import { exportBody, exportQuery, filtersToParams, itemsQuery, normaliseFilters, paramsToFilters, sameFilters, summaryQuery } from "./trip-query";

const FULL: TripFilters = {
  kind: "quote",
  statuses: ["quote:quoted", "quote:in_play"],
  agentIds: ["u1", "u2"],
  travel: "nextYear",
  created: "last7",
  guests: "3-4",
  destinations: ["Lanzarote", "Cancun, Mexico"],
  sources: ["SHOP", "PHONE_ENQUIRY"],
  priceMin: 1000,
  priceMax: 5000,
  q: "HAY10482",
};

describe("filter query string", () => {
  it("writes nothing for the default filters", () => {
    expect(filtersToParams(EMPTY_TRIP_FILTERS).toString()).toBe("");
  });

  it("writes lists as comma values and destinations as repeated params", () => {
    const p = filtersToParams(FULL);
    expect(p.get("kind")).toBe("quote");
    expect(p.get("statuses")).toBe("quote:quoted,quote:in_play");
    expect(p.get("agentIds")).toBe("u1,u2");
    expect(p.get("sources")).toBe("SHOP,PHONE_ENQUIRY");
    expect(p.getAll("destinations")).toEqual(["Lanzarote", "Cancun, Mexico"]);
    expect(p.get("priceMin")).toBe("1000");
    expect(p.get("priceMax")).toBe("5000");
    expect(p.get("q")).toBe("HAY10482");
  });

  it("round-trips every field", () => {
    expect(paramsToFilters(filtersToParams(FULL))).toEqual(FULL);
    expect(paramsToFilters(filtersToParams(EMPTY_TRIP_FILTERS))).toEqual(EMPTY_TRIP_FILTERS);
  });

  it("round-trips through a real query string", () => {
    expect(paramsToFilters(new URLSearchParams(filtersToParams(FULL).toString()))).toEqual(FULL);
  });

  it("keeps a zero price bound and drops an empty one", () => {
    expect(filtersToParams({ ...EMPTY_TRIP_FILTERS, priceMin: 0 }).get("priceMin")).toBe("0");
    expect(paramsToFilters(new URLSearchParams("priceMin=0")).priceMin).toBe(0);
    expect(paramsToFilters(new URLSearchParams("priceMin=")).priceMin).toBeNull();
  });

  it("trims the search text and omits a blank one", () => {
    expect(filtersToParams({ ...EMPTY_TRIP_FILTERS, q: "  lau  " }).get("q")).toBe("lau");
    expect(filtersToParams({ ...EMPTY_TRIP_FILTERS, q: "   " }).has("q")).toBe(false);
  });

  it("falls back to defaults for values it does not know", () => {
    const f = paramsToFilters(new URLSearchParams("kind=nope&travel=soon&created=x&guests=9&statuses=bogus,quote:lost&sources=FAX&priceMax=abc"));
    expect(f.kind).toBe("all");
    expect(f.travel).toBe("any");
    expect(f.created).toBe("any");
    expect(f.guests).toBe("any");
    expect(f.statuses).toEqual(["quote:lost"]);
    expect(f.sources).toEqual([]);
    expect(f.priceMax).toBeNull();
  });
});

describe("request query strings", () => {
  it("adds sort, group and paging to the filters", () => {
    const p = new URLSearchParams(itemsQuery(FULL, { sort: "price", dir: "desc", groupBy: "month", page: 2, pageSize: 15 }));
    expect(p.get("sort")).toBe("price");
    expect(p.get("dir")).toBe("desc");
    expect(p.get("groupBy")).toBe("month");
    expect(p.get("page")).toBe("2");
    expect(p.get("pageSize")).toBe("15");
    expect(p.get("kind")).toBe("quote");
  });

  it("sends the group for the summary", () => {
    expect(new URLSearchParams(summaryQuery(EMPTY_TRIP_FILTERS, "status")).get("groupBy")).toBe("status");
  });

  it("sends columns, and ids only when rows are ticked", () => {
    const all = new URLSearchParams(exportQuery(EMPTY_TRIP_FILTERS, "created", "desc", ["client", "price"]));
    expect(all.get("columns")).toBe("client,price");
    expect(all.has("ids")).toBe(false);
    const some = new URLSearchParams(exportQuery(EMPTY_TRIP_FILTERS, "created", "desc", ["client"], ["booking:b1", "quote:q1"]));
    expect(some.get("ids")).toBe("booking:b1,quote:q1");
  });
});

describe("exportBody", () => {
  it("carries filters, sort, columns and every ticked id in the body (no URL)", () => {
    const ids = Array.from({ length: 400 }, (_, i) => `quote:${i}`);
    const body = exportBody({ ...FULL, q: "  spain " }, "price", "desc", ["client", "price"], ids);
    expect(body).toMatchObject({ sort: "price", dir: "desc", columns: ["client", "price"], filters: { kind: "quote", q: "spain" } });
    expect(body.ids).toHaveLength(400);
  });
});

describe("normaliseFilters and sameFilters", () => {
  it("fills a stored view's missing fields with defaults", () => {
    expect(normaliseFilters({ kind: "booking" })).toEqual({ ...EMPTY_TRIP_FILTERS, kind: "booking" });
    expect(normaliseFilters(null)).toEqual(EMPTY_TRIP_FILTERS);
  });

  it("ignores the order of list values", () => {
    const a = { ...EMPTY_TRIP_FILTERS, agentIds: ["a", "b"] };
    const b = { ...EMPTY_TRIP_FILTERS, agentIds: ["b", "a"] };
    expect(sameFilters(a, b)).toBe(true);
    expect(sameFilters(a, { ...EMPTY_TRIP_FILTERS, agentIds: ["a"] })).toBe(false);
  });
});
