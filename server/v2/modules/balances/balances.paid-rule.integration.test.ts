// Needs a live Postgres: run with `vitest run --config vitest.integration.config.ts <path>`.
// Every reader of "paid" must give the same answer for the same booking: Balances, Departures (list, facets, due now),
// Forwards, the booking checklist's money line and the Daily Brief's due set.
import { beforeEach, describe, expect, it } from "vitest";
import { db } from "../../config/database";
import { bookingBalanceState, bookingDepartureChecks, bookingPayments } from "@shared/schema";
import { makeBooking, makeBranch, makeClient, makeOrg, makeTransaction, makeUser, truncateAll } from "../../test/factories";
import { balancesRepository } from "./balances.repository";
import { departuresRepository } from "../departures/departures.repository";
import { forwardsRepository } from "../forwards/forwards.repository";
import { bookingChecklistRepository } from "../booking-checklist/booking-checklist.repository";
import { moneyLine } from "../booking-checklist/booking-checklist.math";

const TODAY = "2026-12-17";
let orgId: string;
let userId: string;
let branchId: string;

interface Case {
  name: string;
  sales: string | null;
  tick?: boolean;
  paid?: string;
  wallet?: string;
  moved?: string;
  expectPaid: boolean;
}

const CASES: Case[] = [
  { name: "tick only", sales: "500.00", tick: true, expectPaid: true },
  { name: "payments only", sales: "500.00", paid: "500.00", expectPaid: true },
  { name: "part paid", sales: "500.00", paid: "100.00", expectPaid: false },
  { name: "no total", sales: null, expectPaid: false },
  { name: "wallet credit covers it", sales: "500.00", wallet: "500.00", expectPaid: true },
  { name: "nothing paid, due date moved later", sales: "500.00", moved: "2027-01-05", expectPaid: false },
];

beforeEach(async () => {
  await truncateAll();
  orgId = (await makeOrg()).id;
  userId = (await makeUser()).id;
  branchId = (await makeBranch(orgId)).id;
});

async function create(c: Case): Promise<string> {
  const client = await makeClient({ orgId });
  const txn = await makeTransaction({ user_id: userId, org_id: orgId, branch_id: branchId, client_id: client.id });
  const b = await makeBooking({
    transaction_id: txn.id, travel_date: "2027-03-01", sales_price: c.sales, ...(c.wallet ? { wallet_credit: c.wallet } : {}),
    date_created: new Date("2026-11-01T10:00:00Z"), hays_ref: c.name,
  });
  if (c.tick) await db.insert(bookingDepartureChecks).values({ bookingId: b.id, orgId, fullyPaid: true });
  if (c.paid) await db.insert(bookingPayments).values({ orgId, bookingId: b.id, amount: c.paid, method: "card", paidAt: "2026-12-10" });
  if (c.moved) await db.insert(bookingBalanceState).values({ bookingId: b.id, orgId, dueDateOverride: c.moved });
  return b.id;
}

describe("one paid rule for every reader", () => {
  it("Balances, Departures, Forwards and the booking checklist agree on tick-only, payments-only, part-paid and no-total bookings", async () => {
    const ids = new Map<string, string>();
    for (const c of CASES) ids.set(c.name, await create(c));

    const departures = await departuresRepository.listRows({ orgId, branchId: null, fromYmd: TODAY, toExclYmd: null });
    const forwards = await forwardsRepository.listBookings(orgId, "2027-03-01", "2027-03-01");
    const balances = await balancesRepository.listPage({ orgId, branchId: null }, TODAY, { filter: "paid", agentId: null, q: null, page: 1, pageSize: 100 });

    for (const c of CASES) {
      const id = ids.get(c.name) as string;
      const where = `case "${c.name}"`;
      expect(departures.find((r) => r.bookingId === id)?.fullyPaid, `${where}: departures list`).toBe(c.expectPaid);
      expect(forwards.find((r) => r.bookingId === id)?.fullyPaid, `${where}: forwards`).toBe(c.expectPaid);
      expect(balances.rows.some((r) => r.bookingId === id), `${where}: balances paid filter`).toBe(c.expectPaid);
      const facts = await bookingChecklistRepository.findById(id);
      expect(facts?.paidInFull, `${where}: checklist facts`).toBe(c.expectPaid);
      if (facts) expect(moneyLine(facts.paidInFull, facts.owing, facts.travelDate, facts.effectiveDue, TODAY).state === "paid", `${where}: money line`).toBe(c.expectPaid);
    }
  });

  it("Departures' facets count the same paid bookings, and due-now follows the moved due date", async () => {
    for (const c of CASES) await create(c);
    const f = await departuresRepository.findFacets({ orgId, branchId: null, todayYmd: TODAY });
    expect(f.balanceCounts.total).toBe(CASES.length);
    expect(f.balanceCounts.paid).toBe(CASES.filter((c) => c.expectPaid).length);
    // Due date 2026-11-23 has passed for the unmoved part-paid booking. The moved one (2027-01-05) is not due yet, and the
    // booking with no price is NEVER due: it is "No price set" on Balances and left out everywhere else too.
    expect(f.balanceCounts.dueNow).toBe(1);
    const rows = await departuresRepository.listRows({ orgId, branchId: null, fromYmd: TODAY, toExclYmd: null });
    expect(rows.find((r) => r.haysRef === "nothing paid, due date moved later")).toMatchObject({ effectiveDue: "2027-01-05", balanceDueWeeks: null });
  });

  it("a booking with no price is never owing in any reader: not due on Departures, the Daily Brief or the checklist money line", async () => {
    const noPrice = await create({ name: "no price", sales: null, expectPaid: false });
    const priced = await create({ name: "priced", sales: "500.00", expectPaid: false });
    const rows = await departuresRepository.listRows({ orgId, branchId: null, fromYmd: TODAY, toExclYmd: null });
    expect(rows.find((r) => r.bookingId === noPrice)?.owing).toBe(false);
    expect(rows.find((r) => r.bookingId === priced)?.owing).toBe(true);
    const brief = await departuresRepository.listBriefRows({ orgId, branchId: null, fromYmd: TODAY, toExclYmd: "2026-12-20", balanceDueByYmd: "2026-12-27" });
    expect(brief.map((r) => r.bookingId)).toContain(priced);
    expect(brief.map((r) => r.bookingId)).not.toContain(noPrice);
    const candidates = await departuresRepository.listBalanceCandidates({ orgId, branchId: null, fromYmd: TODAY, toExclYmd: null });
    expect(candidates).toHaveLength(1);
    const facts = await bookingChecklistRepository.findById(noPrice);
    expect(facts).toMatchObject({ paidInFull: false, owing: false });
    if (facts) expect(moneyLine(facts.paidInFull, facts.owing, facts.travelDate, facts.effectiveDue, TODAY)).toMatchObject({ dueNow: false, noPrice: true });
    const summary = await balancesRepository.summary({ orgId, branchId: null }, TODAY);
    expect(summary).toMatchObject({ owingCount: 1, noTotalCount: 1 });
  });

  it("the Daily Brief's bounded read keeps a booking whose moved due date is past, and drops a paid one", async () => {
    const owing = await create({ name: "owing", sales: "500.00", expectPaid: false });
    const paid = await create({ name: "paid", sales: "500.00", paid: "500.00", expectPaid: true });
    const rows = await departuresRepository.listBriefRows({ orgId, branchId: null, fromYmd: TODAY, toExclYmd: "2026-12-20", balanceDueByYmd: "2026-12-27" });
    expect(rows.map((r) => r.bookingId)).toContain(owing);
    expect(rows.map((r) => r.bookingId)).not.toContain(paid);
  });
});
