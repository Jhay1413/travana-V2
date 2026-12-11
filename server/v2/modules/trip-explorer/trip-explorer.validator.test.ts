import { describe, it, expect } from "vitest";
import { EMPTY_TRIP_FILTERS, TRIP_EXPORT_COLUMNS, TRIP_LIMITS } from "@shared/trip-explorer/trip-explorer.contract";
import {
  createViewValidator,
  exportBodyValidator,
  normaliseQuery,
  parseExportBody,
  parseExportQuery,
  parseFiltersQuery,
  parseItemsQuery,
  parseSummaryQuery,
  reassignValidator,
  tripFiltersSchema,
  tripQueryValidator,
  viewIdValidator,
} from "./trip-explorer.validator";

const ok = (query: Record<string, unknown>) => tripQueryValidator.safeParse({ query });
const messageOf = (r: { success: boolean; error?: { errors: Array<{ message: string }> } }) => r.error?.errors[0]?.message;
const UUID = "3f6b2a40-0b1c-4c52-9a53-7a1e5a1d2c11";

describe("trip explorer query validator", () => {
  it("an empty query is every default", () => {
    expect(ok({}).success).toBe(true);
    expect(parseFiltersQuery({})).toEqual(EMPTY_TRIP_FILTERS);
    expect(parseItemsQuery({})).toMatchObject({ sort: "created", dir: "desc", groupBy: "none", page: 1, pageSize: TRIP_LIMITS.pageSize });
  });

  it("reads every filter in the documented query-string format", () => {
    const f = parseFiltersQuery({
      kind: "quote",
      statuses: "quote:quoted,quote:in_play,booking:LOST",
      agentIds: "u1,u2",
      travel: "next30",
      created: "last7",
      guests: "3-4",
      destinations: ["Spain, Mainland", "Cyprus"],
      sources: "SHOP,WHATSAPP",
      priceMin: "5000",
      priceMax: "9000",
      q: "  Smith  ",
    });
    expect(f).toEqual({
      kind: "quote", statuses: ["quote:quoted", "quote:in_play", "booking:LOST"], agentIds: ["u1", "u2"], travel: "next30",
      created: "last7", guests: "3-4", destinations: ["Spain, Mainland", "Cyprus"], sources: ["SHOP", "WHATSAPP"],
      priceMin: 5000, priceMax: 9000, q: "Smith",
    });
  });

  it("a single destinations param is one name, even with a comma in it", () => {
    expect(parseFiltersQuery({ destinations: "Spain, Mainland" }).destinations).toEqual(["Spain, Mainland"]);
  });

  it("blank values mean not set", () => {
    const f = parseFiltersQuery({ kind: "", statuses: "", travel: "", priceMin: "", priceMax: "", q: "" });
    expect(f).toEqual(EMPTY_TRIP_FILTERS);
  });

  it("refuses unknown enum values, statuses and sources with a message", () => {
    expect(messageOf(ok({ kind: "holiday" }))).toBe("Unknown kind");
    expect(messageOf(ok({ statuses: "quote:sent" }))).toBe("Unknown status");
    expect(messageOf(ok({ statuses: "enquiry:Converted" }))).toBe("Unknown status");
    expect(messageOf(ok({ sources: "TWITTER" }))).toBe("Unknown source");
    expect(messageOf(ok({ travel: "soon" }))).toBe("Unknown travel window");
    expect(messageOf(ok({ created: "never" }))).toBe("Unknown created window");
    expect(messageOf(ok({ guests: "9" }))).toBe("Unknown guests band");
    expect(messageOf(ok({ sort: "colour" }))).toBe("Unknown sort");
    expect(messageOf(ok({ groupBy: "colour" }))).toBe("Unknown groupBy");
    expect(messageOf(ok({ dir: "up" }))).toBe("dir must be asc or desc");
  });

  it("accepts the same status on different kinds", () => {
    expect(ok({ statuses: "enquiry:LOST,booking:LOST" }).success).toBe(true);
  });

  it("prices are whole non-negative pounds and the range must be ordered", () => {
    expect(messageOf(ok({ priceMin: "abc" }))).toBe("Prices must be whole pounds");
    expect(messageOf(ok({ priceMin: "10.5" }))).toBe("Prices must be whole pounds");
    expect(messageOf(ok({ priceMin: "-1" }))).toBe("Prices cannot be negative");
    expect(messageOf(ok({ priceMin: "9000", priceMax: "5000" }))).toBe("The lowest price is above the highest price");
    expect(ok({ priceMin: "5000", priceMax: "5000" }).success).toBe(true);
    expect(ok({ priceMin: "0" }).success).toBe(true);
  });

  it("limits the search text and the page size", () => {
    expect(ok({ q: "x".repeat(TRIP_LIMITS.searchMax) }).success).toBe(true);
    expect(messageOf(ok({ q: "x".repeat(TRIP_LIMITS.searchMax + 1) }))).toContain("Search is limited");
    expect(ok({ pageSize: String(TRIP_LIMITS.maxPageSize) }).success).toBe(true);
    expect(messageOf(ok({ pageSize: String(TRIP_LIMITS.maxPageSize + 1) }))).toContain("pageSize is limited");
    expect(messageOf(ok({ pageSize: "0" }))).toBe("pageSize must be at least 1");
    expect(messageOf(ok({ page: "0" }))).toBe("page must be 1 or more");
    expect(messageOf(ok({ page: "two" }))).toBe("page must be a number");
  });

  it("a nested query object is refused rather than trusted", () => {
    expect(ok({ agentIds: { $ne: "x" } }).success).toBe(false);
    expect(ok({ kind: ["quote", "booking"] }).success).toBe(false);
  });

  it("sort defaults: newest first, but a named sort starts ascending", () => {
    expect(parseItemsQuery({})).toMatchObject({ sort: "created", dir: "desc" });
    expect(parseItemsQuery({ dir: "asc" })).toMatchObject({ sort: "created", dir: "asc" });
    expect(parseItemsQuery({ sort: "price" })).toMatchObject({ sort: "price", dir: "asc" });
    expect(parseItemsQuery({ sort: "price", dir: "desc" })).toMatchObject({ sort: "price", dir: "desc" });
  });

  it("summary reads filters and groupBy", () => {
    expect(parseSummaryQuery({ kind: "booking", groupBy: "month" })).toMatchObject({ groupBy: "month", filters: { kind: "booking" } });
  });

  it("export columns come back in the contract order, de-duplicated, and default to all", () => {
    expect(parseExportQuery({ columns: "price,client,price,status" }).columns).toEqual(["client", "status", "price"]);
    expect(parseExportQuery({}).columns).toEqual([...TRIP_EXPORT_COLUMNS]);
    expect(messageOf(ok({ columns: "client,password" }))).toBe("Unknown export column");
  });

  it("export ids must be <kind>:<uuid>, and are limited", () => {
    expect(parseExportQuery({ ids: `quote:${UUID},booking:${UUID},quote:${UUID}` }).ids).toEqual([`quote:${UUID}`, `booking:${UUID}`]);
    expect(messageOf(ok({ ids: "quote:1; DROP TABLE x" }))).toBe("Unknown row id");
    expect(messageOf(ok({ ids: UUID }))).toBe("Unknown row id");
    const many = Array.from({ length: TRIP_LIMITS.exportMaxRows + 1 }, () => `quote:${UUID}`).join(",");
    expect(messageOf(ok({ ids: many }))).toBe("Too many rows selected");
  });

  it("POST export: filters, sort, columns and ids come from the body (a long selection is accepted)", () => {
    const many = Array.from({ length: 300 }, (_, i) => `quote:3f6b2a40-0b1c-4c52-9a53-7a1e5a1d${String(i).padStart(4, "0")}`);
    expect(exportBodyValidator.safeParse({ body: { filters: { kind: "quote" }, sort: "price", dir: "desc", columns: ["price"], ids: many } }).success).toBe(true);
    const parsed = parseExportBody({ filters: { kind: "quote" }, sort: "price", dir: "desc", columns: ["price", "client"], ids: [...many, many[0]] });
    expect(parsed).toMatchObject({ filters: { ...EMPTY_TRIP_FILTERS, kind: "quote" }, sort: "price", dir: "desc", columns: ["client", "price"] });
    expect(parsed.ids).toHaveLength(300);
    expect(parseExportBody({})).toMatchObject({ filters: EMPTY_TRIP_FILTERS, sort: "created", dir: "desc", ids: [] });
  });

  it("POST export refuses unknown fields, bad ids, unknown columns and an inverted price range", () => {
    const r = (body: unknown) => exportBodyValidator.safeParse({ body });
    expect(r({ colour: "red" }).success).toBe(false);
    expect(r({ ids: ["quote:1; DROP"] }).success).toBe(false);
    expect(r({ columns: ["password"] }).success).toBe(false);
    expect(r({ filters: { priceMin: 500, priceMax: 100 } }).success).toBe(false);
  });

  it("normaliseQuery leaves a non-object alone", () => {
    expect(normaliseQuery(undefined)).toBeUndefined();
  });
});

describe("tripFiltersSchema (saved view body)", () => {
  it("accepts a complete object and fills the gaps", () => {
    expect(tripFiltersSchema.parse({})).toEqual(EMPTY_TRIP_FILTERS);
    expect(tripFiltersSchema.parse({ kind: "booking", travel: "next30" })).toMatchObject({ kind: "booking", travel: "next30", statuses: [] });
  });
  it("refuses unknown keys and bad values (the same rules as the query)", () => {
    expect(tripFiltersSchema.safeParse({ colour: "red" }).success).toBe(false);
    expect(tripFiltersSchema.safeParse({ statuses: ["quote:sent"] }).success).toBe(false);
    expect(tripFiltersSchema.safeParse({ priceMin: 10, priceMax: 5 }).success).toBe(false);
    expect(tripFiltersSchema.safeParse({ priceMin: 1.5 }).success).toBe(false);
    expect(tripFiltersSchema.safeParse({ q: "x".repeat(81) }).success).toBe(false);
    expect(tripFiltersSchema.safeParse({ agentIds: Array.from({ length: 101 }, (_, i) => `u${i}`) }).success).toBe(false);
  });
});

describe("view and reassign validators", () => {
  it("a view needs a trimmed name of 1..40 characters and valid filters", () => {
    const parsed = createViewValidator.parse({ body: { name: "  My view 1  ", filters: {} } });
    expect(parsed.body.name).toBe("My view 1");
    expect(createViewValidator.safeParse({ body: { name: "   ", filters: {} } }).success).toBe(false);
    expect(createViewValidator.safeParse({ body: { name: "x".repeat(41), filters: {} } }).success).toBe(false);
    expect(createViewValidator.safeParse({ body: { name: "x".repeat(40), filters: {} } }).success).toBe(true);
    expect(createViewValidator.safeParse({ body: { name: "ok", filters: { kind: "nope" } } }).success).toBe(false);
    expect(createViewValidator.safeParse({ body: { name: "ok" } }).success).toBe(false);
  });

  it("view id must be a uuid", () => {
    expect(viewIdValidator.safeParse({ params: { id: UUID } }).success).toBe(true);
    expect(viewIdValidator.safeParse({ params: { id: "1 OR 1=1" } }).success).toBe(false);
  });

  it("reassign takes 1..100 deal ids and an agent", () => {
    const ids = (n: number) => Array.from({ length: n }, () => UUID);
    expect(reassignValidator.safeParse({ body: { transactionIds: ids(1), agentId: "u1" } }).success).toBe(true);
    expect(reassignValidator.safeParse({ body: { transactionIds: ids(100), agentId: "u1" } }).success).toBe(true);
    expect(reassignValidator.safeParse({ body: { transactionIds: ids(101), agentId: "u1" } }).success).toBe(false);
    expect(reassignValidator.safeParse({ body: { transactionIds: [], agentId: "u1" } }).success).toBe(false);
    expect(reassignValidator.safeParse({ body: { transactionIds: ["x"], agentId: "u1" } }).success).toBe(false);
    expect(reassignValidator.safeParse({ body: { transactionIds: ids(1), agentId: "" } }).success).toBe(false);
  });
});
