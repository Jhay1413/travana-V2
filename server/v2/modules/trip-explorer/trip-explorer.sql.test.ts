import { describe, it, expect } from "vitest";
import { sql, type SQL } from "drizzle-orm";
import { PgDialect } from "drizzle-orm/pg-core";
import { EMPTY_TRIP_FILTERS, TRIP_GROUP_KEYS } from "@shared/trip-explorer/trip-explorer.contract";
import type { Scope } from "../../utils/scope";
import { filterConds, groupOrderBy, groupSpec, sortBy, sourceFrom, whereOf } from "./trip-explorer.sql";
import type { TripQuery } from "./trip-explorer.types";

const render = (q: SQL) => new PgDialect().sqlToQuery(q);
const scope = (over: Partial<Scope> = {}): Scope => ({
  orgId: "org-1", branchId: "branch-1", orgRole: "agent", orgRoles: ["agent"], userId: "user-1", branchType: "shop", ownsHomeworkerBranch: false, ...over,
});
const query = (over: Partial<TripQuery["filters"]> = {}, bounds: Partial<TripQuery["bounds"]> = {}): TripQuery => ({
  filters: { ...EMPTY_TRIP_FILTERS, ...over },
  bounds: { travelFrom: null, travelTo: null, createdFrom: null, createdTo: null, ...bounds },
});
const where = (q: TripQuery) => render(whereOf(filterConds(q)));

describe("the shared source", () => {
  it("is the three current-stage branches UNION ALL'd, each with the scope applied", () => {
    const out = render(sql`SELECT 1 FROM ${sourceFrom(scope())}`);
    expect(out.sql.match(/UNION ALL/g)).toHaveLength(2);
    expect(out.sql).toContain(`"transaction"."status" = 'on_enquiry'`);
    expect(out.sql).toContain(`"transaction"."status" = 'on_quote'`);
    expect(out.sql).toContain(`"transaction"."status" = 'on_booking'`);
    // org scope, once per branch
    expect(out.params.filter((p) => p === "org-1").length).toBeGreaterThanOrEqual(3);
    expect(out.sql.match(/"transaction"\."org_id" = \$/g)).toHaveLength(3);
    expect(out.sql.match(/"transaction"\."is_test" IS NOT TRUE/g)).toHaveLength(3);
  });

  it("drops Converted and deleted enquiries, copies/free/deleted quotes, and soft-deleted bookings, but keeps LOST", () => {
    const out = render(sql`SELECT 1 FROM ${sourceFrom(scope())}`).sql;
    expect(out).toContain(`"enquiry_table"."status"::text IS DISTINCT FROM 'Converted'`);
    expect(out).toContain(`"enquiry_table"."deleted_at" IS NULL`);
    expect(out).toContain(`"quote_table"."isQuoteCopy" IS NOT TRUE`);
    expect(out).toContain(`"quote_table"."isFreeQuote" IS NOT TRUE`);
    expect(out).toContain(`"quote_table"."deleted_at" IS NULL`);
    expect(out).toContain(`("booking_table"."is_active" IS NULL OR "booking_table"."is_active" = true)`);
    expect(out).not.toMatch(/<> 'LOST'|!= 'lost'/);
    expect(out).not.toContain(`"transaction"."is_active"`);
  });

  it("an org admin is org-wide, an agent is pinned to their shop, a homeworker sees only their own", () => {
    const admin = render(sql`SELECT 1 FROM ${sourceFrom(scope({ orgRole: "org_admin", orgRoles: ["org_admin"] }))}`).sql;
    expect(admin).not.toContain(`"transaction"."branch_id" =`);
    const agent = render(sql`SELECT 1 FROM ${sourceFrom(scope())}`).sql;
    expect(agent).toContain(`"transaction"."branch_id" =`);
    const hw = render(sql`SELECT 1 FROM ${sourceFrom(scope({ orgRole: "homeworker", orgRoles: ["homeworker"], ownsHomeworkerBranch: true }))}`);
    expect(hw.sql).toContain(`"transaction"."user_id" =`);
    expect(hw.params).toContain("user-1");
  });

  it("an agent with no shop sees nothing (fail closed)", () => {
    expect(render(sql`SELECT 1 FROM ${sourceFrom(scope({ branchId: null }))}`).sql.match(/AND false/g)?.length).toBeGreaterThanOrEqual(3);
  });
});

describe("filters", () => {
  it("no filter = TRUE", () => {
    expect(where(query()).sql).toBe("TRUE");
  });

  it("every request value is a bound parameter, never part of the SQL text", () => {
    const hostile = "x'; DROP TABLE transaction; --";
    const out = where(query({ q: hostile, destinations: [hostile], agentIds: [hostile], statuses: [hostile as never] }));
    expect(out.sql).not.toContain("DROP");
    expect(out.params).toContain(hostile);
  });

  it("escapes LIKE wildcards in the search and searches client, title, reference and destination", () => {
    const out = where(query({ q: "50%_off" }));
    expect(out.params).toEqual(["%50\\%\\_off%", "%50\\%\\_off%", "%50\\%\\_off%", "%50\\%\\_off%"]);
    for (const c of ["client_name", "title", "reference", "destination"]) expect(out.sql).toContain(`src.${c} ILIKE`);
  });

  it("the title is searched only when one is stored, so the 'Untitled' placeholder never matches", () => {
    expect(where(query({ q: "untitled" })).sql).toContain("src.title_set AND src.title ILIKE");
  });

  it("combines fields with AND, values within a field with IN (OR)", () => {
    const out = where(query({ kind: "quote", statuses: ["quote:quoted", "quote:in_play"], sources: ["SHOP", "WHATSAPP"], agentIds: ["a", "b"] }));
    expect(out.sql).toContain("src.kind = $1");
    expect(out.sql).toContain("src.status IN ($2, $3)");
    expect(out.sql).toContain("src.agent_id IN ($4, $5)");
    expect(out.sql).toContain("src.source IN ($6, $7)");
    expect(out.sql.match(/ AND /g)).toHaveLength(3);
  });

  it("price bounds are inclusive and exclude trips with no price", () => {
    const out = where(query({ priceMin: 5000, priceMax: 9000 }));
    expect(out.sql).toContain("src.price >= $1");
    expect(out.sql).toContain("src.price <= $2");
    expect(out.params).toEqual([5000, 9000]);
  });

  it("guest bands are on the total guests", () => {
    expect(where(query({ guests: "1-2" })).sql).toContain("src.guests BETWEEN 1 AND 2");
    expect(where(query({ guests: "3-4" })).sql).toContain("src.guests BETWEEN 3 AND 4");
    expect(where(query({ guests: "5+" })).sql).toContain("src.guests >= 5");
  });

  it("travel windows compare the travel date; created windows compare the London day", () => {
    const out = where(query({}, { travelFrom: "2026-12-11", travelTo: "2027-01-10", createdFrom: "2026-12-04", createdTo: "2026-12-11" }));
    expect(out.sql).toContain("src.travel_date >= $1::date");
    expect(out.sql).toContain("src.travel_date <= $2::date");
    expect(out.sql).toContain("(src.created_at AT TIME ZONE 'Europe/London')::date >= $3::date");
    expect(out.sql).toContain("(src.created_at AT TIME ZONE 'Europe/London')::date <= $4::date");
  });

  it("the section tiles ignore kind and statuses but keep every other filter", () => {
    const q = query({ kind: "quote", statuses: ["quote:quoted"], agentIds: ["a"], priceMin: 1 });
    const out = render(whereOf(filterConds(q, { ignoreKindAndStatuses: true })));
    expect(out.sql).not.toContain("src.kind");
    expect(out.sql).not.toContain("src.status");
    expect(out.sql).toContain("src.agent_id IN");
    expect(out.sql).toContain("src.price >=");
  });

  it("a selection of ids is an IN list (an empty selection matches nothing)", () => {
    expect(render(whereOf(filterConds(query(), { ids: ["quote:1", "booking:2"] }))).sql).toContain("src.id IN ($1, $2)");
    expect(render(whereOf(filterConds(query(), { ids: [] }))).sql).toContain("FALSE");
  });
});

describe("ordering", () => {
  it("sorts nulls last in either direction, then newest first, then id", () => {
    for (const dir of ["asc", "desc"] as const) {
      const out = render(sortBy("price", dir)).sql;
      expect(out).toBe(`src.price ${dir.toUpperCase()} NULLS LAST, src.created_at DESC, src.id ASC`);
    }
  });

  it("margin is null-safe (no price, or no profit, sorts last)", () => {
    expect(render(sortBy("margin", "desc")).sql).toContain("CASE WHEN src.price > 0 AND src.profit IS NOT NULL THEN src.profit / src.price END");
  });

  it("the group order is one definition shared by the items and the summary", () => {
    for (const g of TRIP_GROUP_KEYS.filter((k) => k !== "none")) {
      const spec = groupSpec(g);
      expect(spec.order.length).toBeGreaterThan(0);
      expect(spec.groupBy.length).toBeGreaterThan(0);
      expect(render(groupOrderBy(spec)).sql).toContain(" ASC");
    }
  });

  it("groups by month on the travel month, with no-date rows last", () => {
    const spec = groupSpec("month");
    expect(render(spec.key).sql).toBe(`COALESCE(to_char(src.travel_date, 'YYYY-MM'), '')`);
    expect(render(groupOrderBy(spec)).sql).toBe(`(to_char(src.travel_date, 'YYYY-MM') IS NULL) ASC, COALESCE(to_char(src.travel_date, 'YYYY-MM'), '') ASC`);
  });
});

describe("sourceFrom shape", () => {
  it("is fenced with OFFSET 0 so a column named several times is computed once", () => {
    const scope = { orgId: "o1", branchId: null, orgRole: "org_admin", orgRoles: ["org_admin"], userId: "u1", branchType: null, ownsHomeworkerBranch: false } as const;
    const { sql: text } = new PgDialect().sqlToQuery(sourceFrom({ ...scope, orgRoles: [...scope.orgRoles] }));
    expect(text.startsWith("(SELECT * FROM (")).toBe(true);
    expect(text.endsWith(") AS stages OFFSET 0) AS src")).toBe(true);
  });
});
