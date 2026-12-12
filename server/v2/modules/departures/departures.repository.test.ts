import { describe, it, expect, beforeEach, vi } from "vitest";

vi.mock("../../config/database", async () => {
  const m = await import("../../test/capture-db");
  return { db: m.captureDb };
});

import { departuresRepository } from "./departures.repository";
import { renderOrderBy, renderWhere, resetCapture, setRows, whereCalls } from "../../test/capture-db";

beforeEach(() => resetCapture());

const OPEN = { orgId: "o1", branchId: null, fromYmd: null, toExclYmd: null };

describe("departuresRepository.listRows", () => {
  it("is org first, branch narrowed, not LOST and bounded by travel date", async () => {
    await departuresRepository.listRows({ orgId: "o1", branchId: "b1", fromYmd: "2026-10-20", toExclYmd: "2026-10-27" });
    const { text, params } = renderWhere(0);
    expect(text.startsWith('("client_table"."org_id" = ')).toBe(true);
    expect(params[0]).toBe("o1");
    expect(text).toContain('"transaction"."branch_id" = ');
    expect(text).toContain("<> 'LOST'");
    expect(text).toContain('"booking_table"."travel_date" >= ');
    expect(text).toContain('"booking_table"."travel_date" < ');
    expect(params).toEqual(expect.arrayContaining(["b1", "2026-10-20", "2026-10-27"]));
  });

  it("sorts by travel date, then client name", async () => {
    await departuresRepository.listRows(OPEN);
    const order = renderOrderBy(0);
    const dateAt = order.indexOf('"booking_table"."travel_date"');
    expect(dateAt).toBeGreaterThanOrEqual(0);
    expect(order.indexOf("lower(")).toBeGreaterThan(dateAt);
  });

  it("returns the rows the database gave", async () => {
    setRows([{ bookingId: "bk1" }]);
    expect(await departuresRepository.listRows(OPEN)).toEqual([{ bookingId: "bk1" }]);
  });
});

describe("departuresRepository.listBalanceCandidates", () => {
  it("is org first, upcoming, live and only bookings not ticked fully paid", async () => {
    await departuresRepository.listBalanceCandidates({ orgId: "o1", branchId: "b1", fromYmd: "2026-10-20", toExclYmd: null });
    const { text, params } = renderWhere(0);
    expect(text).toContain('"client_table"."org_id" = ');
    expect(text).toContain('"transaction"."branch_id" = ');
    expect(text).toContain("<> 'LOST'");
    expect(text).toContain('"booking_table"."travel_date" >= ');
    expect(text).toContain('"booking_departure_checks"."fully_paid" IS NOT TRUE');
    expect(params).toEqual(expect.arrayContaining(["o1", "b1", "2026-10-20"]));
  });

  it("returns the date and weeks the database gave", async () => {
    setRows([{ travelDate: "2027-01-26", balanceDueWeeks: null }]);
    expect(await departuresRepository.listBalanceCandidates(OPEN)).toEqual([{ travelDate: "2027-01-26", balanceDueWeeks: null }]);
  });
});

describe("departuresRepository.listRows limit", () => {
  it("still returns rows when a limit is set", async () => {
    setRows([{ bookingId: "bk1" }]);
    expect(await departuresRepository.listRows({ ...OPEN, limit: 6 })).toEqual([{ bookingId: "bk1" }]);
  });
});

const TICKETS = { orgId: "o1", branchId: null, todayYmd: "2026-10-20", q: null, limit: 25, offset: 0, show: "todo", operator: null } as const;
const BALANCES = { orgId: "o1", branchId: "b1", todayYmd: "2026-10-20", q: null, limit: 25, offset: 0, show: "unpaid", supplier: null } as const;

describe("departuresRepository.findTicketsPage", () => {
  it("filters in SQL (org first, from today, not completed) and orders by travel date, name, booking id", async () => {
    await departuresRepository.findTicketsPage(TICKETS);
    const { text, params } = renderWhere(0);
    expect(text.startsWith('("client_table"."org_id" = ')).toBe(true);
    expect(text).toContain('"booking_departure_checks"."completed" IS NOT TRUE');
    expect(params).toEqual(expect.arrayContaining(["o1", "2026-10-20"]));
    const order = renderOrderBy(0);
    expect(order.indexOf('"booking_table"."travel_date"')).toBeLessThan(order.indexOf("lower("));
    expect(order.indexOf("lower(")).toBeLessThan(order.lastIndexOf('"booking_table"."id"'));
  });

  it("returns the rows and the total of the whole filtered set, without the total column", async () => {
    setRows([{ bookingId: "a", totalCount: 51 }, { bookingId: "b", totalCount: 51 }]);
    expect(await departuresRepository.findTicketsPage(TICKETS)).toEqual({ rows: [{ bookingId: "a" }, { bookingId: "b" }], total: 51 });
  });

  it("an empty first page is a total of 0 without a second query", async () => {
    setRows([]);
    expect(await departuresRepository.findTicketsPage(TICKETS)).toEqual({ rows: [], total: 0 });
    expect(whereCalls).toHaveLength(1);
  });

  it("an empty later page asks for the count separately (same filter)", async () => {
    setRows([]);
    await departuresRepository.findTicketsPage({ ...TICKETS, offset: 50, q: "rhodes" });
    expect(renderWhere(0).text).toBe(renderWhere(1).text);
    expect(renderWhere(1).params).toContain("%rhodes%");
  });
});

describe("departuresRepository.findBalancesPage", () => {
  it("narrows the branch, reads the paid tick and puts balance due now first", async () => {
    await departuresRepository.findBalancesPage(BALANCES);
    const { text, params } = renderWhere(0);
    expect(text).toContain('"transaction"."branch_id" = ');
    expect(text).toContain('"booking_departure_checks"."fully_paid" IS NOT TRUE');
    expect(params).toEqual(expect.arrayContaining(["o1", "b1", "2026-10-20"]));
    const order = renderOrderBy(0);
    expect(order).toContain("COALESCE(");
    expect(order.indexOf(") DESC")).toBeGreaterThan(0);
    expect(order.indexOf(") DESC")).toBeLessThan(order.indexOf('"booking_table"."travel_date" ASC'));
  });
});

describe("departuresRepository.listBookingIds / findFacets", () => {
  it("lists the ids of the scope", async () => {
    setRows([{ id: "a" }, { id: "b" }]);
    expect(await departuresRepository.listBookingIds({ ...OPEN, fromYmd: "2026-10-20" })).toEqual(["a", "b"]);
  });

  it("builds the counts, a missing checks row counting as not done / not paid", async () => {
    setRows([{ total: 10, done: 4, noPassport: 3, leavingSoon: 2, paid: 5, dueNow: 2, name: "TUI" }]);
    const out = await departuresRepository.findFacets({ orgId: "o1", branchId: null, todayYmd: "2026-10-20" });
    expect(out.ticketCounts).toEqual({ total: 10, done: 4, todo: 6, noPassport: 3, leavingSoon: 2 });
    expect(out.balanceCounts).toEqual({ total: 10, paid: 5, unpaid: 5, dueNow: 2, notDueYet: 3 });
    expect(out.operatorNames).toEqual(["TUI"]);
    // Both queries share the scope: org first, live, from today. Neither takes a search, Show, dropdown or page.
    for (const i of [0, 1]) {
      expect(renderWhere(i).text.startsWith('("client_table"."org_id" = ')).toBe(true);
      expect(renderWhere(i).params).toContain("2026-10-20");
      expect(renderWhere(i).text).not.toContain("ILIKE");
    }
  });

  it("drops blank operator names", async () => {
    setRows([{ name: " " }, { name: null }, { name: "Jet2" }]);
    expect((await departuresRepository.findFacets({ orgId: "o1", branchId: null, todayYmd: "2026-10-20" })).operatorNames).toEqual(["Jet2"]);
  });
});

describe("departuresRepository.findRow", () => {
  it("filters on the booking id with no date bound, and returns null when nothing matches", async () => {
    setRows([]);
    expect(await departuresRepository.findRow({ ...OPEN, bookingId: "bk1" })).toBeNull();
    const { text, params } = renderWhere(0);
    expect(text).toContain('"booking_table"."id" = ');
    expect(text).not.toContain('"booking_table"."travel_date"');
    expect(params).toContain("bk1");
  });

  it("returns the first row", async () => {
    setRows([{ bookingId: "bk1" }]);
    expect(await departuresRepository.findRow({ ...OPEN, bookingId: "bk1" })).toEqual({ bookingId: "bk1" });
  });
});

describe("departuresRepository.findUserName / upsertCheck", () => {
  it("looks the user up by id", async () => {
    setRows([{ name: "Ann Lee" }]);
    expect(await departuresRepository.findUserName("u1")).toBe("Ann Lee");
    expect(renderWhere(0).params).toContain("u1");
    setRows([]);
    expect(await departuresRepository.findUserName("u2")).toBeNull();
  });

  it("returns the stored row from the upsert", async () => {
    const stored = { checkIn: true };
    setRows([stored]);
    const out = await departuresRepository.upsertCheck(
      "o1",
      "bk1",
      { checkIn: true },
      { by: "u1", byName: "Ann", at: new Date("2026-10-20T10:00:00Z"), what: "Check in" },
    );
    expect(out).toBe(stored);
  });
});
