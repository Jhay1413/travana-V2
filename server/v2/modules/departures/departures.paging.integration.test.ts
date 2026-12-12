// Needs a live Postgres: run with `npm run test:integration`. Written, not run by `npm test`.
// The paged Tickets / Balances queries, the facets and the SQL due-now rule, against the throwaway test database.
import { describe, it, expect, beforeEach } from "vitest";
import { and, eq, sql } from "drizzle-orm";
import { db } from "../../config/database";
import {
  accomodation_list, booking, bookingDepartureChecks, booking_accomodation, clientTable, destination, org_tour_operator,
  resorts, tour_operator, transaction,
} from "@shared/schema";
import { truncateAll, makeOrg, makeBranch, makeUser, makeClient, makeTransaction, makeBooking } from "../../test/factories";
import { departuresRepository } from "./departures.repository";
import { departuresService } from "./departures.service";
import { dueNowExpr, finalBalanceDateExpr } from "./departures.sql";
import { finalBalanceDate, isBalanceDue } from "./departures.math";
import type { BalancesPageFilter, TicketsPageFilter } from "./departures.types";

const TODAY = "2026-10-20";

let orgA: { id: string };
let orgB: { id: string };
let branchX: { id: string };
let branchY: { id: string };
let branchZ: { id: string };
let ann: { id: string };
let tui: { id: string };
let jet2: { id: string };

interface DealOpts {
  orgId?: string;
  branchId?: string;
  travelDate: string;
  first?: string;
  surname?: string;
  hays?: string;
  supplierRef?: string;
  operatorId?: string | null;
  status?: "BOOKED" | "LOST";
  destinationName?: string;
  checks?: Partial<typeof bookingDepartureChecks.$inferInsert>;
}

async function deal(o: DealOpts): Promise<{ id: string }> {
  const orgId = o.orgId ?? orgA.id;
  const client = await makeClient({ orgId, firstName: o.first ?? "Pat", surename: o.surname ?? "Smith" });
  const txn = await makeTransaction({ user_id: ann.id, org_id: orgId, branch_id: o.branchId ?? branchX.id, client_id: client.id });
  const b = await makeBooking({
    transaction_id: txn.id,
    travel_date: o.travelDate,
    booking_status: o.status ?? "BOOKED",
    hays_ref: o.hays ?? "HAY-0",
    supplier_ref: o.supplierRef ?? "SUP-0",
    main_tour_operator_id: o.operatorId === undefined ? null : o.operatorId,
  });
  if (o.destinationName) {
    const [dest] = await db.insert(destination).values({ name: o.destinationName }).returning();
    const [resort] = await db.insert(resorts).values({ name: "Resort", destination_id: dest.id }).returning();
    const [acc] = await db.insert(accomodation_list).values({ name: "Hotel", resorts_id: resort.id }).returning();
    await db.insert(booking_accomodation).values({ booking_id: b.id, accomodation_id: acc.id, is_primary: true });
  }
  if (o.checks) await db.insert(bookingDepartureChecks).values({ bookingId: b.id, orgId, ...o.checks });
  return b;
}

const base = { orgId: "", branchId: null as string | null, todayYmd: TODAY, q: null as string | null, limit: 25, offset: 0 };
const tickets = (over: Partial<TicketsPageFilter> = {}) =>
  departuresRepository.findTicketsPage({ ...base, orgId: orgA.id, show: "all", operator: null, ...over });
const balances = (over: Partial<BalancesPageFilter> = {}) =>
  departuresRepository.findBalancesPage({ ...base, orgId: orgA.id, show: "all", supplier: null, ...over });
const refs = (rows: Array<{ haysRef: string }>) => rows.map((r) => r.haysRef);

beforeEach(async () => {
  await truncateAll();
  orgA = await makeOrg();
  orgB = await makeOrg();
  branchX = await makeBranch(orgA.id, { name: "X" });
  branchY = await makeBranch(orgA.id, { name: "Y" });
  branchZ = await makeBranch(orgB.id, { name: "Z" });
  ann = await makeUser();
  [tui] = await db.insert(tour_operator).values({ name: "TUI" }).returning();
  [jet2] = await db.insert(tour_operator).values({ name: "Jet2holidays" }).returning();
  await db.insert(org_tour_operator).values({ org_id: orgA.id, tour_operator_id: tui.id, balance_due_weeks: 16 });
});

describe("paged lists: scope", () => {
  it("holds the organisation (or one shop), live bookings from today on, never LOST, never another organisation", async () => {
    await deal({ travelDate: "2026-10-22", hays: "IN-X" });
    await deal({ travelDate: "2026-10-23", hays: "IN-Y", branchId: branchY.id });
    await deal({ travelDate: "2026-10-20", hays: "TODAY" });
    await deal({ travelDate: "2026-10-19", hays: "PAST" });
    await deal({ travelDate: "2026-10-24", hays: "LOST", status: "LOST" });
    await deal({ travelDate: "2026-10-25", hays: "OTHER-ORG", orgId: orgB.id, branchId: branchZ.id });

    expect(refs((await tickets()).rows)).toEqual(["TODAY", "IN-X", "IN-Y"]);
    expect(refs((await balances()).rows)).toEqual(expect.arrayContaining(["TODAY", "IN-X", "IN-Y"]));
    expect(refs((await tickets({ branchId: branchY.id })).rows)).toEqual(["IN-Y"]);
    expect(refs((await balances({ branchId: branchY.id })).rows)).toEqual(["IN-Y"]);
    expect((await tickets()).total).toBe(3);
  });
});

describe("paged lists: Show", () => {
  beforeEach(async () => {
    await deal({ travelDate: "2026-10-22", hays: "NO-ROW" });
    await deal({ travelDate: "2026-10-23", hays: "STARTED", checks: { checkIn: true } });
    await deal({ travelDate: "2026-10-24", hays: "DONE", checks: { completed: true, fullyPaid: true } });
    await deal({ travelDate: "2026-10-25", hays: "PAID-NOT-DONE", checks: { fullyPaid: true } });
  });

  it("Tickets: to do is not completed (a missing row counts), completed, all", async () => {
    expect(refs((await tickets({ show: "todo" })).rows)).toEqual(["NO-ROW", "STARTED", "PAID-NOT-DONE"]);
    expect(refs((await tickets({ show: "done" })).rows)).toEqual(["DONE"]);
    expect((await tickets({ show: "all" })).total).toBe(4);
  });

  it("Balances: not paid (a missing row counts), fully paid, all", async () => {
    expect(refs((await balances({ show: "unpaid" })).rows).sort()).toEqual(["NO-ROW", "STARTED"]);
    expect(refs((await balances({ show: "paid" })).rows).sort()).toEqual(["DONE", "PAID-NOT-DONE"]);
    expect((await balances({ show: "all" })).total).toBe(4);
  });
});

describe("paged lists: search", () => {
  beforeEach(async () => {
    await deal({ travelDate: "2026-10-22", hays: "HAY-100", first: "Ann", surname: "Lee", destinationName: "Rhodes", operatorId: tui.id, supplierRef: "TUI-9" });
    await deal({ travelDate: "2026-10-23", hays: "HAY-200", first: "Bob", surname: "Marsh", destinationName: "Malaga", operatorId: jet2.id, supplierRef: "JET-7" });
    await deal({ travelDate: "2026-10-24", hays: "HAY-300", first: "Cat", surname: "O'Neil" });
  });

  it("Tickets searches Hays number, client name (first and surname, as written), destination and operator, ignoring case", async () => {
    expect(refs((await tickets({ q: "hay-200" })).rows)).toEqual(["HAY-200"]);
    expect(refs((await tickets({ q: "ann lee" })).rows)).toEqual(["HAY-100"]);
    expect(refs((await tickets({ q: "LEE" })).rows)).toEqual(["HAY-100"]);
    expect(refs((await tickets({ q: "malaga" })).rows)).toEqual(["HAY-200"]);
    expect(refs((await tickets({ q: "jet2" })).rows)).toEqual(["HAY-200"]);
    expect(refs((await tickets({ q: "o'neil" })).rows)).toEqual(["HAY-300"]);
  });

  it("Tickets does NOT search the supplier reference; Balances does, and searches the lead passenger", async () => {
    expect((await tickets({ q: "TUI-9" })).total).toBe(0);
    expect(refs((await balances({ q: "tui-9" })).rows)).toEqual(["HAY-100"]);
    expect(refs((await balances({ q: "bob marsh" })).rows)).toEqual(["HAY-200"]);
    expect(refs((await balances({ q: "rhodes" })).rows)).toEqual(["HAY-100"]);
    expect(refs((await balances({ q: "JET" })).rows)).toEqual(["HAY-200"]);
  });

  it("LIKE wildcards in the text are literal", async () => {
    await deal({ travelDate: "2026-10-26", hays: "50%_OFF" });
    expect(refs((await tickets({ q: "%" })).rows)).toEqual(["50%_OFF"]);
    expect(refs((await tickets({ q: "_" })).rows)).toEqual(["50%_OFF"]);
    expect(refs((await tickets({ q: "0%_" })).rows)).toEqual(["50%_OFF"]);
    expect((await tickets({ q: "\\" })).total).toBe(0);
  });

  it("filters by operator name (exact) and combines with Show and search", async () => {
    expect(refs((await tickets({ operator: "TUI" })).rows)).toEqual(["HAY-100"]);
    expect(refs((await balances({ supplier: "Jet2holidays" })).rows)).toEqual(["HAY-200"]);
    expect((await tickets({ operator: "TUI", q: "bob" })).total).toBe(0);
    expect((await tickets({ operator: "tui" })).total).toBe(0);
  });
});

describe("paged lists: order", () => {
  it("Tickets: travel date, then name, then booking id", async () => {
    await deal({ travelDate: "2026-10-30", hays: "LATE", first: "Aaa", surname: "A" });
    await deal({ travelDate: "2026-10-22", hays: "Z-NAME", first: "Zed", surname: "Z" });
    await deal({ travelDate: "2026-10-22", hays: "A-NAME", first: "amy", surname: "Z" });
    const twinA = await deal({ travelDate: "2026-10-22", hays: "TWIN-1", first: "Same", surname: "Name" });
    const twinB = await deal({ travelDate: "2026-10-22", hays: "TWIN-2", first: "Same", surname: "Name" });
    const twins = twinA.id < twinB.id ? ["TWIN-1", "TWIN-2"] : ["TWIN-2", "TWIN-1"];
    expect(refs((await tickets()).rows)).toEqual(["A-NAME", ...twins, "Z-NAME", "LATE"]);
  });

  it("Balances: balance due now first, then travel date, name and id", async () => {
    // TUI is 16 weeks: due from 112 days before travel. No operator = 14 weeks (98 days).
    // With no operator the rule is 14 weeks: due from 2026-10-20 for anything leaving before 2027-01-27.
    await deal({ travelDate: "2027-03-01", hays: "FAR-NOT-DUE" });
    await deal({ travelDate: "2026-12-20", hays: "LATE-DUE", first: "B" });
    await deal({ travelDate: "2026-11-02", hays: "SOON-DUE-C", first: "C" });
    await deal({ travelDate: "2026-11-02", hays: "SOON-DUE-A", first: "A" });
    await deal({ travelDate: "2027-02-10", hays: "MID-NOT-DUE" });
    await deal({ travelDate: "2026-10-21", hays: "PAID-SOON", checks: { fullyPaid: true } });
    expect(refs((await balances()).rows)).toEqual([
      "SOON-DUE-A", "SOON-DUE-C", "LATE-DUE", "PAID-SOON", "MID-NOT-DUE", "FAR-NOT-DUE",
    ]);
  });
});

describe("paged lists: pages and totals", () => {
  beforeEach(async () => {
    for (let i = 1; i <= 7; i++) await deal({ travelDate: `2026-11-${String(i).padStart(2, "0")}`, hays: `R${i}` });
  });

  it("slices by limit and offset and reports the size of the whole filtered set on every page", async () => {
    const p1 = await tickets({ limit: 3, offset: 0 });
    const p2 = await tickets({ limit: 3, offset: 3 });
    const p3 = await tickets({ limit: 3, offset: 6 });
    expect([refs(p1.rows), refs(p2.rows), refs(p3.rows)]).toEqual([["R1", "R2", "R3"], ["R4", "R5", "R6"], ["R7"]]);
    expect([p1.total, p2.total, p3.total]).toEqual([7, 7, 7]);
  });

  it("a page past the end is empty but still knows the total; an empty first page is 0", async () => {
    const past = await tickets({ limit: 3, offset: 9 });
    expect(past).toEqual({ rows: [], total: 7 });
    expect(await tickets({ limit: 3, offset: 0, q: "no-such-thing" })).toEqual({ rows: [], total: 0 });
    expect(await balances({ limit: 3, offset: 9 })).toEqual({ rows: [], total: 7 });
  });

  it("the total follows the search and Show", async () => {
    expect((await tickets({ q: "r1" })).total).toBe(1);
    expect((await tickets({ show: "done" })).total).toBe(0);
  });
});

describe("facets", () => {
  it("counts the whole scope, with a missing checks row meaning not done / not paid", async () => {
    // TUI (16 weeks): travel 2026-12-01 is due (final 2026-08-11). No operator (14 weeks): 2027-03-01 not due yet.
    await deal({ travelDate: "2026-10-22", hays: "A", operatorId: tui.id }); // due, nothing ticked
    await deal({ travelDate: "2026-10-21", hays: "B", checks: { completed: true, passportInfo: true, fullyPaid: true } }); // done and paid
    await deal({ travelDate: "2027-03-01", hays: "C", operatorId: jet2.id }); // not due yet, far away
    await deal({ travelDate: "2026-10-23", hays: "D", checks: { passportInfo: true } }); // leaving within 3 days, passport in
    await deal({ travelDate: "2026-10-24", hays: "E", operatorId: tui.id }); // 4 days away
    await deal({ travelDate: "2026-10-19", hays: "PAST" }); // departed: out
    await deal({ travelDate: "2026-10-25", hays: "LOST", status: "LOST" }); // out
    await deal({ travelDate: "2026-10-25", hays: "OTHER", orgId: orgB.id, branchId: branchZ.id, operatorId: tui.id }); // other org: out

    const f = await departuresRepository.findFacets({ orgId: orgA.id, branchId: null, todayYmd: TODAY });
    // A (due, no passport, leaving soon), B (done), C, D (leaving soon), E (4 days: 24 > 23, not soon)
    expect(f.ticketCounts).toEqual({ total: 5, done: 1, todo: 4, noPassport: 3, leavingSoon: 2 });
    // Due now: A (TUI 16w), D (14w, 2026-10-23 due long ago), E (TUI). B is paid. C: 2027-03-01 minus 98 days = 2026-11-23: not due.
    expect(f.balanceCounts).toEqual({ total: 5, paid: 1, unpaid: 4, dueNow: 3, notDueYet: 1 });
    expect([...f.operatorNames].sort()).toEqual(["Jet2holidays", "TUI"]);
  });

  it("is narrowed by the shop only, and an empty scope is all zeros", async () => {
    await deal({ travelDate: "2026-10-22", hays: "X" });
    await deal({ travelDate: "2026-10-23", hays: "Y", branchId: branchY.id });
    const y = await departuresRepository.findFacets({ orgId: orgA.id, branchId: branchY.id, todayYmd: TODAY });
    expect(y.ticketCounts.total).toBe(1);
    const none = await departuresRepository.findFacets({ orgId: orgB.id, branchId: null, todayYmd: TODAY });
    expect(none.ticketCounts).toEqual({ total: 0, done: 0, todo: 0, noPassport: 0, leavingSoon: 0 });
    expect(none.balanceCounts).toEqual({ total: 0, paid: 0, unpaid: 0, dueNow: 0, notDueYet: 0 });
    expect(none.operatorNames).toEqual([]);
  });

  it("lists the ids of the scope for the sync", async () => {
    const a = await deal({ travelDate: "2026-10-22" });
    await deal({ travelDate: "2026-10-10" });
    const ids = await departuresRepository.listBookingIds({ orgId: orgA.id, branchId: null, fromYmd: TODAY, toExclYmd: null });
    expect(ids).toEqual([a.id]);
  });
});

describe("SQL due-now rule equals the math rule", () => {
  it("agrees with isBalanceDue / finalBalanceDate on the boundary day, a null weeks value, a past trip and a paid trip", async () => {
    const [zero] = await db.insert(tour_operator).values({ name: "ZeroWeeks" }).returning();
    await db.insert(org_tour_operator).values({ org_id: orgA.id, tour_operator_id: zero.id, balance_due_weeks: 0 });
    const cases: Array<{ travelDate: string; operatorId: string | null; paid?: boolean }> = [
      { travelDate: "2027-02-08", operatorId: tui.id }, // 16 weeks: final date is exactly today
      { travelDate: "2027-02-07", operatorId: tui.id }, // one day later than the boundary: due
      { travelDate: "2027-02-09", operatorId: tui.id }, // one day before the boundary: not due
      { travelDate: "2027-01-26", operatorId: null }, // no operator: 14 weeks, boundary
      { travelDate: "2027-01-25", operatorId: null },
      { travelDate: "2027-01-27", operatorId: null },
      { travelDate: "2027-01-26", operatorId: jet2.id }, // operator without an org link: 14 weeks
      { travelDate: "2026-10-19", operatorId: tui.id }, // already departed
      { travelDate: "2026-10-20", operatorId: tui.id }, // leaves today
      { travelDate: "2026-10-20", operatorId: zero.id }, // zero weeks, leaves today: due
      { travelDate: "2026-10-21", operatorId: zero.id }, // zero weeks, leaves tomorrow: not due
      { travelDate: "2026-12-01", operatorId: tui.id, paid: true }, // paid: never due
      { travelDate: "2028-02-29", operatorId: tui.id }, // leap day
    ];
    for (const c of cases) {
      await deal({ travelDate: c.travelDate, operatorId: c.operatorId, checks: c.paid ? { fullyPaid: true } : undefined });
    }

    const rows = await db
      .select({
        travelDate: sql<string>`${booking.travel_date}::text`,
        weeks: org_tour_operator.balance_due_weeks,
        paid: bookingDepartureChecks.fullyPaid,
        sqlDue: dueNowExpr(TODAY),
        sqlFinal: sql<string>`${finalBalanceDateExpr()}::text`,
      })
      .from(booking)
      .innerJoin(transaction, eq(booking.transaction_id, transaction.id))
      .innerJoin(clientTable, eq(transaction.client_id, clientTable.id))
      .leftJoin(bookingDepartureChecks, eq(bookingDepartureChecks.bookingId, booking.id))
      .leftJoin(org_tour_operator, and(eq(org_tour_operator.tour_operator_id, booking.main_tour_operator_id), eq(org_tour_operator.org_id, orgA.id)));

    expect(rows).toHaveLength(cases.length);
    for (const r of rows) {
      expect(r.sqlFinal, `final balance date for ${r.travelDate}`).toBe(finalBalanceDate(r.travelDate, r.weeks));
      const expected = !(r.paid ?? false) && isBalanceDue(r.travelDate, r.weeks, TODAY);
      expect(r.sqlDue, `due now for ${r.travelDate} weeks=${r.weeks} paid=${r.paid}`).toBe(expected);
    }
    // The cases above really exercise both answers.
    expect(rows.some((r) => r.sqlDue)).toBe(true);
    expect(rows.some((r) => !r.sqlDue)).toBe(true);
  });

  it("the balances order puts exactly the math-due bookings first", async () => {
    await deal({ travelDate: "2027-02-08", hays: "BOUNDARY-DUE", operatorId: tui.id });
    await deal({ travelDate: "2027-02-09", hays: "DAY-BEFORE-NOT-DUE", operatorId: tui.id });
    await deal({ travelDate: "2026-11-01", hays: "NO-OPERATOR-DUE" });
    const out = await balances();
    expect(refs(out.rows)).toEqual(["NO-OPERATOR-DUE", "BOUNDARY-DUE", "DAY-BEFORE-NOT-DUE"]);
  });
});

describe("departuresService paged reads: scope per role and branch", () => {
  const scopeOf = (orgRole: string, orgId: string, branchId: string | null) =>
    ({ orgId, branchId, orgRole, orgRoles: [orgRole], userId: ann.id }) as never;

  beforeEach(async () => {
    await deal({ travelDate: "2026-10-22", hays: "X1" });
    await deal({ travelDate: "2026-10-23", hays: "Y1", branchId: branchY.id });
    await deal({ travelDate: "2026-10-24", hays: "Z1", orgId: orgB.id, branchId: branchZ.id });
  });

  const NOW = new Date("2026-10-20T10:00:00Z");

  it("an org admin sees the organisation, or one shop of it; another organisation's shop is a 404", async () => {
    const admin = scopeOf("org_admin", orgA.id, null);
    expect(refs((await departuresService.ticketsPage(admin, {}, NOW)).rows)).toEqual(["X1", "Y1"]);
    expect(refs((await departuresService.ticketsPage(admin, { branchId: branchY.id }, NOW)).rows)).toEqual(["Y1"]);
    await expect(departuresService.ticketsPage(admin, { branchId: branchZ.id }, NOW)).rejects.toMatchObject({ statusCode: 404 });
    expect((await departuresService.facets(admin, undefined, NOW)).ticketCounts.total).toBe(2);
    expect((await departuresService.facets(admin, branchY.id, NOW)).ticketCounts.total).toBe(1);
  });

  it("a branch manager only ever sees their own shop, in every list and in the counts", async () => {
    const manager = scopeOf("branch_manager", orgA.id, branchX.id);
    expect(refs((await departuresService.ticketsPage(manager, {}, NOW)).rows)).toEqual(["X1"]);
    expect(refs((await departuresService.balancesPage(manager, {}, NOW)).rows)).toEqual(["X1"]);
    expect((await departuresService.facets(manager, undefined, NOW)).balanceCounts.total).toBe(1);
    await expect(departuresService.ticketsPage(manager, { branchId: branchY.id }, NOW)).rejects.toMatchObject({ statusCode: 403 });
    await expect(departuresService.facets(manager, branchY.id, NOW)).rejects.toMatchObject({ statusCode: 403 });
  });

  it("a platform admin is held to the selected organisation; a scope without one is a 403", async () => {
    expect(refs((await departuresService.balancesPage(scopeOf("platform_admin", orgB.id, null), {}, NOW)).rows)).toEqual(["Z1"]);
    await expect(departuresService.ticketsPage(scopeOf("org_admin", "", null), {}, NOW)).rejects.toMatchObject({ statusCode: 403 });
  });

  it("the page knows its own numbers", async () => {
    const admin = scopeOf("org_admin", orgA.id, null);
    expect(await departuresService.ticketsPage(admin, { pageSize: 1, page: 2 }, NOW)).toMatchObject({ total: 2, page: 2, pageSize: 1 });
  });
});
