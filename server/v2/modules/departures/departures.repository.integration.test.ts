// Needs a live Postgres: run with `npm run test:integration`. Written, not run by `npm test`.
import { describe, it, expect, beforeEach } from "vitest";
import { departuresRepository } from "./departures.repository";
import { finalBalanceDate } from "./departures.math";
import { db } from "../../config/database";
import { org_tour_operator, tour_operator } from "@shared/schema";
import {
  truncateAll, makeOrg, makeBranch, makeUser, makeClient, makeTransaction, makeBooking,
} from "../../test/factories";

let orgA: { id: string };
let orgB: { id: string };
let branchX: { id: string };
let branchY: { id: string };
let ann: { id: string };
let live: { id: string };

async function deal(orgId: string, branchId: string, travelDate: string, status: "BOOKED" | "LOST" = "BOOKED") {
  const client = await makeClient({ orgId });
  const txn = await makeTransaction({ user_id: ann.id, org_id: orgId, branch_id: branchId, client_id: client.id });
  return makeBooking({ transaction_id: txn.id, travel_date: travelDate, booking_status: status, sales_price: "1000.00" });
}

beforeEach(async () => {
  await truncateAll();
  orgA = await makeOrg();
  orgB = await makeOrg();
  branchX = await makeBranch(orgA.id, { name: "X" });
  branchY = await makeBranch(orgA.id, { name: "Y" });
  const branchZ = await makeBranch(orgB.id, { name: "Z" });
  ann = await makeUser();

  live = await deal(orgA.id, branchX.id, "2026-10-22");
  await deal(orgA.id, branchX.id, "2026-10-21", "LOST");
  await deal(orgA.id, branchX.id, "2026-10-10");
  await deal(orgA.id, branchY.id, "2026-10-23");
  await deal(orgB.id, branchZ.id, "2026-10-22");
});

describe("departuresRepository (integration)", () => {
  it("lists the organisation, never LOST or other organisations, from the lower bound", async () => {
    const rows = await departuresRepository.listRows({ orgId: orgA.id, branchId: null, fromYmd: "2026-10-20", toExclYmd: null });
    expect(rows.map((r) => r.travelDate)).toEqual(["2026-10-22", "2026-10-23"]);
  });

  it("a branch filter keeps only that branch", async () => {
    const rows = await departuresRepository.listRows({ orgId: orgA.id, branchId: branchY.id, fromYmd: null, toExclYmd: null });
    expect(rows.map((r) => r.travelDate)).toEqual(["2026-10-23"]);
  });

  it("the upper bound is exclusive", async () => {
    const rows = await departuresRepository.listRows({ orgId: orgA.id, branchId: null, fromYmd: "2026-10-20", toExclYmd: "2026-10-23" });
    expect(rows.map((r) => r.travelDate)).toEqual(["2026-10-22"]);
  });

  it("the first tick creates the row, later ticks change only their own column", async () => {
    const at = new Date("2026-10-20T10:00:00Z");
    await departuresRepository.upsertCheck(orgA.id, live.id, { checkIn: true }, { by: ann.id, byName: "Ann", at, what: "Check in" });
    const second = await departuresRepository.upsertCheck(orgA.id, live.id, { fullyPaid: true }, { by: ann.id, byName: "Ann", at, what: "Fully paid" });
    expect(second).toMatchObject({ checkIn: true, fullyPaid: true, lastChangeWhat: "Fully paid" });

    const row = await departuresRepository.findRow({ orgId: orgA.id, branchId: null, fromYmd: null, toExclYmd: null, bookingId: live.id });
    expect(row).toMatchObject({ checkIn: true, fullyPaid: true, passportInfo: false });
  });

  it("findRow is null for another organisation", async () => {
    const row = await departuresRepository.findRow({ orgId: orgB.id, branchId: null, fromYmd: null, toExclYmd: null, bookingId: live.id });
    expect(row).toBeNull();
  });
});

describe("departuresRepository.listBalanceCandidates and limit (integration)", () => {
  async function operator(name: string, orgId: string, weeks: number | null) {
    const [op] = await db.insert(tour_operator).values({ name }).returning();
    if (weeks !== null) await db.insert(org_tour_operator).values({ org_id: orgId, tour_operator_id: op.id, balance_due_weeks: weeks });
    return op;
  }

  async function dealWith(orgId: string, branchId: string, travelDate: string, mainOperatorId: string | null) {
    const client = await makeClient({ orgId });
    const txn = await makeTransaction({ user_id: ann.id, org_id: orgId, branch_id: branchId, client_id: client.id });
    // Priced: a booking with no price is never owing, so it would not be a balance candidate.
    return makeBooking({ transaction_id: txn.id, travel_date: travelDate, main_tour_operator_id: mainOperatorId, sales_price: "1000.00" });
  }

  it("returns upcoming unpaid live bookings with the operator's weeks, null without an org link, org scoped", async () => {
    const sixteen = await operator("Sixteen Weeks Ltd", orgA.id, 16);
    const unlinked = await operator("Not Linked Ltd", orgA.id, null);
    const otherOrgOnly = await operator("Other Org Ltd", orgB.id, 9);
    await dealWith(orgA.id, branchX.id, "2026-11-01", sixteen.id);
    await dealWith(orgA.id, branchX.id, "2026-11-02", unlinked.id);
    await dealWith(orgA.id, branchX.id, "2026-11-03", null);
    // Operator linked only for org B: org A must not see org B's weeks.
    await dealWith(orgA.id, branchX.id, "2026-11-04", otherOrgOnly.id);
    const paid = await dealWith(orgA.id, branchX.id, "2026-11-05", sixteen.id);
    await departuresRepository.upsertCheck(orgA.id, paid.id, { fullyPaid: true }, { by: ann.id, byName: "Ann", at: new Date("2026-10-20T10:00:00Z"), what: "Fully paid" });
    await dealWith(orgA.id, branchX.id, "2026-10-01", sixteen.id); // already departed

    const out = await departuresRepository.listBalanceCandidates({ orgId: orgA.id, branchId: null, fromYmd: "2026-10-20", toExclYmd: null });
    // The due date in force is the operator-weeks date: 16 weeks for the linked operator, 14 without a link for this org.
    const byDate = new Map(out.map((r) => [r.travelDate, r.effectiveDue]));
    expect(byDate.get("2026-11-01")).toBe(finalBalanceDate("2026-11-01", 16));
    expect(byDate.get("2026-11-02")).toBe(finalBalanceDate("2026-11-02", null));
    expect(byDate.get("2026-11-03")).toBe(finalBalanceDate("2026-11-03", null));
    expect(byDate.get("2026-11-04")).toBe(finalBalanceDate("2026-11-04", null));
    expect(byDate.has("2026-11-05")).toBe(false); // ticked paid
    expect(byDate.has("2026-10-01")).toBe(false); // departed
    // The seed beforeEach adds 2026-10-22 and 2026-10-23 (org A, unpaid, live) and a LOST deal that must stay out.
    expect(byDate.has("2026-10-22")).toBe(true);
    expect(byDate.has("2026-10-21")).toBe(false);
  });

  it("limit keeps the soonest rows in date, client name, id order", async () => {
    const rows = await departuresRepository.listRows({ orgId: orgA.id, branchId: null, fromYmd: "2026-10-20", toExclYmd: null, limit: 1 });
    expect(rows.map((r) => r.travelDate)).toEqual(["2026-10-22"]);
  });
});

describe("departuresRepository.listRows balanceDueWeeks (integration)", () => {
  it("carries the main operator's weeks for this org, null without an org link", async () => {
    const [op] = await db.insert(tour_operator).values({ name: "Weeks Op Ltd" }).returning();
    await db.insert(org_tour_operator).values({ org_id: orgA.id, tour_operator_id: op.id, balance_due_weeks: 16 });
    const client = await makeClient({ orgId: orgA.id });
    const txn = await makeTransaction({ user_id: ann.id, org_id: orgA.id, branch_id: branchX.id, client_id: client.id });
    await makeBooking({ transaction_id: txn.id, travel_date: "2026-11-11", main_tour_operator_id: op.id });
    const rows = await departuresRepository.listRows({ orgId: orgA.id, branchId: null, fromYmd: "2026-10-20", toExclYmd: null });
    expect(rows.find((r) => r.travelDate === "2026-11-11")?.balanceDueWeeks).toBe(16);
    expect(rows.find((r) => r.travelDate === "2026-10-22")?.balanceDueWeeks).toBeNull();
    // Another organisation's weeks for the same operator never apply.
    const other = await departuresRepository.listRows({ orgId: orgB.id, branchId: null, fromYmd: "2026-10-20", toExclYmd: null });
    expect(other.every((r) => r.balanceDueWeeks === null)).toBe(true);
  });
});

describe("live booking on a switched-off deal (integration)", () => {
  it("a BOOKED booking on an inactive deal is listed and is a balance candidate; LOST, inactive booking and test deal stay out", async () => {
    const mk = async (travelDate: string, txnOver: Record<string, unknown>, bookingOver: Record<string, unknown> = {}) => {
      const client = await makeClient({ orgId: orgA.id });
      const txn = await makeTransaction({ user_id: ann.id, org_id: orgA.id, branch_id: branchX.id, client_id: client.id, ...txnOver } as never);
      return makeBooking({ transaction_id: txn.id, travel_date: travelDate, sales_price: "1000.00", ...bookingOver } as never);
    };
    await mk("2026-11-20", { is_active: false }); // a lost quote switched the deal off: still counts
    await mk("2026-11-21", {}, { booking_status: "LOST" });
    await mk("2026-11-22", {}, { is_active: false });
    await mk("2026-11-23", { is_test: true });
    const f = { orgId: orgA.id, branchId: null, fromYmd: "2026-11-01", toExclYmd: null };
    expect((await departuresRepository.listRows(f)).map((r) => r.travelDate)).toEqual(["2026-11-20"]);
    expect((await departuresRepository.listBalanceCandidates(f)).map((r) => r.travelDate)).toEqual(["2026-11-20"]);
  });
});
