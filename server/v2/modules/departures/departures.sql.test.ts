import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, it, expect } from "vitest";
import { PgDialect } from "drizzle-orm/pg-core";
import { and, sql, type SQL } from "drizzle-orm";
import { balancesConds, departureWhere, destinationExpr, dueNowExpr, searchCond, ticketsConds, travelThenNameOrder } from "./departures.sql";
import type { BalancesPageFilter, TicketsPageFilter } from "./departures.types";

const dialect = new PgDialect();
const render = (s: SQL) => dialect.sqlToQuery(s);
const OPEN = { orgId: "o1", branchId: null, fromYmd: null, toExclYmd: null };

describe("departureWhere", () => {
  it("leads with the organisation predicate and keeps only live bookings: not test, booking active, not LOST; the deal's own is_active is not required", () => {
    const q = render(departureWhere(OPEN));
    expect(q.sql.startsWith('("client_table"."org_id" = ')).toBe(true);
    expect(q.params[0]).toBe("o1");
    // A blank (NULL) test flag counts as "not a test", so the shared rule uses IS NOT TRUE.
    expect(q.sql).toContain('"transaction"."is_test" IS NOT TRUE');
    expect(q.sql).not.toContain('"transaction"."is_active"');
    expect(q.sql).toContain('"booking_table"."is_active"');
    expect(q.sql).toContain("<> 'LOST'");
  });

  it("adds the branch only when given", () => {
    expect(render(departureWhere(OPEN)).sql).not.toContain('"transaction"."branch_id"');
    const withBranch = render(departureWhere({ ...OPEN, branchId: "b1" }));
    expect(withBranch.sql).toContain('"transaction"."branch_id" = ');
    expect(withBranch.params).toContain("b1");
  });

  it("bounds the travel date half-open and only when asked", () => {
    expect(render(departureWhere(OPEN)).sql).not.toContain('"booking_table"."travel_date"');
    const bounded = render(departureWhere({ ...OPEN, fromYmd: "2026-10-20", toExclYmd: "2026-10-27" }));
    expect(bounded.sql).toContain('"booking_table"."travel_date" >= ');
    expect(bounded.sql).toContain('"booking_table"."travel_date" < ');
    expect(bounded.params).toEqual(expect.arrayContaining(["2026-10-20", "2026-10-27"]));
  });

  it("narrows to one booking when asked", () => {
    const q = render(departureWhere({ ...OPEN, bookingId: "bk1" }));
    expect(q.sql).toContain('"booking_table"."id" = ');
    expect(q.params).toContain("bk1");
  });
});

const PAGE = { orgId: "o1", branchId: null, todayYmd: "2026-10-20", q: null, limit: 25, offset: 0 };

describe("dueNowExpr / finalBalanceDateExpr", () => {
  it("is not paid, not departed and today on or after travel date minus weeks (14 when unknown), against the given day", () => {
    const q = render(dueNowExpr("2026-10-20"));
    expect(q.sql).toContain('"booking_departure_checks"."fully_paid" IS NOT TRUE');
    expect(q.sql).toContain('"booking_table"."travel_date" >= $1::date');
    expect(q.sql).toContain("$2::date >= ");
    expect(q.sql).toContain('COALESCE("org_tour_operator"."balance_due_weeks", 14) * 7');
    expect(q.params).toEqual(["2026-10-20", "2026-10-20"]);
  });
});

describe("searchCond", () => {
  it("is nothing for blank text", () => {
    expect(searchCond(null, [])).toBeUndefined();
    expect(searchCond("   ", [])).toBeUndefined();
  });

  it("is a case-insensitive contains on every field, with LIKE wildcards matched literally", () => {
    const q = render(searchCond(" 50%_off\\ ", [sql`a`, sql`b`]) as SQL);
    expect(q.sql).toBe("(a ILIKE $1 or b ILIKE $2)");
    expect(q.params).toEqual(["%50\\%\\_off\\\\%", "%50\\%\\_off\\\\%"]);
  });
});

describe("ticketsConds", () => {
  const text = (over: Partial<TicketsPageFilter>) => render(and(...ticketsConds({ ...PAGE, show: "all", operator: null, ...over })) as SQL);

  it("is the live scope from today on, with no Show, operator or search condition for all / none", () => {
    const q = text({});
    expect(q.sql.startsWith('("client_table"."org_id" = ')).toBe(true);
    expect(q.sql).toContain('"booking_table"."travel_date" >= ');
    expect(q.params).toContain("2026-10-20");
    expect(q.sql).not.toContain('"completed"');
    expect(q.sql).not.toContain("ILIKE");
  });

  it("Show to do / completed reads the completed tick, a missing row counting as not completed", () => {
    expect(text({ show: "todo" }).sql).toContain('"booking_departure_checks"."completed" IS NOT TRUE');
    expect(text({ show: "done" }).sql).toContain('"booking_departure_checks"."completed" IS TRUE');
  });

  it("filters the operator by exact name and searches Hays number, client, destination and operator", () => {
    const q = text({ operator: "TUI", q: "rhodes" });
    expect(q.sql).toContain('"tour_operator_table"."name" = ');
    expect(q.params).toEqual(expect.arrayContaining(["TUI", "%rhodes%"]));
    expect(q.sql).toContain('"booking_table"."hays_ref" ILIKE');
    expect(q.sql).toContain("btrim(concat_ws(' ', \"client_table\".\"firstName\"");
    expect(q.sql).toContain("FROM booking_accomodation ba");
    expect(q.sql).not.toContain('"supplier_ref" ILIKE');
  });
});

describe("balancesConds", () => {
  const text = (over: Partial<BalancesPageFilter>) => render(and(...balancesConds({ ...PAGE, show: "all", supplier: null, ...over })) as SQL);

  it("Show not paid / fully paid reads the paid tick", () => {
    expect(text({ show: "unpaid" }).sql).toContain('"booking_departure_checks"."fully_paid" IS NOT TRUE');
    expect(text({ show: "paid" }).sql).toContain('"booking_departure_checks"."fully_paid" IS TRUE');
    expect(text({}).sql).not.toContain('"fully_paid"');
  });

  it("filters the supplier and also searches the supplier reference", () => {
    const q = text({ supplier: "Jet2", q: "S-9" });
    expect(q.sql).toContain('"tour_operator_table"."name" = ');
    expect(q.sql).toContain('"booking_table"."supplier_ref" ILIKE');
    expect(q.params).toEqual(expect.arrayContaining(["Jet2", "%S-9%"]));
  });
});

describe("travelThenNameOrder", () => {
  it("is travel date, then lower-cased full name, then booking id", () => {
    const text = travelThenNameOrder().map((s) => render(s).sql);
    expect(text[0]).toContain('"booking_table"."travel_date"');
    expect(text[1]).toContain("lower(");
    expect(text[2]).toContain('"booking_table"."id"');
  });
});

describe("destinationExpr", () => {
  it("takes the primary accommodation destination, as the pipeline does", () => {
    const q = render(destinationExpr());
    expect(q.sql).toContain("FROM booking_accomodation ba");
    expect(q.sql).toContain("JOIN destination_table d ON r.destination_id = d.id");
    expect(q.sql).toContain('ba.booking_id = "booking_table"."id"');
    expect(q.sql).toContain("ORDER BY ba.is_primary DESC NULLS LAST");
  });
});

describe("destination order stays identical to the pipeline", () => {
  it("is deterministic: primary first, then accommodation id", () => {
    const line = "ORDER BY ba.is_primary DESC NULLS LAST, ba.id";
    expect(render(destinationExpr()).sql).toContain(line);
    const pipeline = readFileSync(resolve(__dirname, "../transaction/transaction.repository.ts"), "utf8");
    expect(pipeline).toContain(line);
  });
});
