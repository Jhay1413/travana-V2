// Needs a live Postgres: run with `npm run test:integration`. Written, not run by `npm test`.
import { describe, it, expect, beforeEach } from "vitest";
import { db } from "../../config/database";
import { bookingDepartureChecks, booking_transfers, tour_operator, shopBreakEvenTable } from "@shared/schema";
import { forwardsRepository as repo } from "./forwards.repository";
import {
  truncateAll, makeOrg, makeBranch, makeUser, makeClient, makeTransaction, makeBooking, makeBookingUpsell, makeBookingAccommodation,
} from "../../test/factories";

// travel 2027-02-10 pays 2026-12-16 (travel - 56 days)
const TRAVEL = "2027-02-10";
const FROM = "2027-01-26";
const TO = "2027-02-25";

let orgA: { id: string };
let orgB: { id: string };
let branchA: { id: string };
let branchB: { id: string };
let ann: { id: string };
let bob: { id: string };
let opMain: { id: string };
let opUpsell: { id: string };
let mainBookingId: string;

type Over = Record<string, unknown>;

async function deal(orgId: string, branchId: string, userId: string, bookingOver: Over = {}, txnOver: Over = {}) {
  const client = await makeClient({ orgId });
  const t = await makeTransaction({ user_id: userId, org_id: orgId, branch_id: branchId, client_id: client.id, ...txnOver } as never);
  return makeBooking({
    transaction_id: t.id, travel_date: TRAVEL, package_commission: "100.00", sales_price: "1000.00",
    main_tour_operator_id: opMain.id, ...bookingOver,
  } as never);
}

/** Excluded rows with distinctive money, so any leak shows in every figure. */
async function excludedDeals(orgId: string, branchId: string, userId: string) {
  const rows = [
    await deal(orgId, branchId, userId, { booking_status: "LOST", package_commission: "1000.00" }),
    await deal(orgId, branchId, userId, { package_commission: "2000.00" }, { is_test: true }),
    await deal(orgId, branchId, userId, { package_commission: "4000.00", is_active: false }),
  ];
  for (const r of rows) await makeBookingUpsell({ booking_id: r.id, commission: "16000.00", sales_price: "32000.00", tour_operator_id: opUpsell.id });
}

beforeEach(async () => {
  await truncateAll();
  orgA = await makeOrg();
  orgB = await makeOrg();
  branchA = await makeBranch(orgA.id, { name: "A" });
  branchB = await makeBranch(orgB.id, { name: "B" });
  ann = await makeUser();
  bob = await makeUser();
  [opMain] = await db.insert(tour_operator).values({ name: "Main Op" }).returning();
  [opUpsell] = await db.insert(tour_operator).values({ name: "Upsell Op" }).returning();

  // Org A: one rich booking. 2 active upsells + 1 inactive, 3 line items in 2 tables, a checks row.
  const main = await deal(orgA.id, branchA.id, ann.id);
  mainBookingId = main.id;
  await makeBookingAccommodation({ booking_id: main.id, commission: "30.00" } as never);
  await makeBookingAccommodation({ booking_id: main.id, commission: "20.00" } as never);
  await db.insert(booking_transfers).values({ booking_id: main.id, commission: "10.00" });
  await makeBookingUpsell({ booking_id: main.id, commission: "25.00", sales_price: "200.00", tour_operator_id: opUpsell.id, added_at: new Date("2020-01-01T00:00:00Z") });
  await makeBookingUpsell({ booking_id: main.id, commission: "15.00", sales_price: "100.00" });
  await makeBookingUpsell({ booking_id: main.id, commission: "999.00", sales_price: "777.00", is_active: false });
  await db.insert(bookingDepartureChecks).values({ bookingId: main.id, orgId: orgA.id, fullyPaid: true });
  await excludedDeals(orgA.id, branchA.id, ann.id);

  // Org B: its own rich booking with different amounts, plus excluded rows.
  const other = await deal(orgB.id, branchB.id, bob.id, { package_commission: "7.00", sales_price: "70.00" });
  await makeBookingAccommodation({ booking_id: other.id, commission: "3.00" } as never);
  await makeBookingUpsell({ booking_id: other.id, commission: "5.00", sales_price: "50.00", tour_operator_id: opUpsell.id });
  await makeBookingUpsell({ booking_id: other.id, commission: "6.00", sales_price: "60.00" });
  await excludedDeals(orgB.id, branchB.id, bob.id);
});

// Org A: commission = 100 + (30+20+10) + 25 + 15 = 200; sales = 1000 + 200 + 100 = 1300.
// Org B: commission = 7 + 3 + 5 + 6 = 21; sales = 70 + 50 + 60 = 180.
const A = { commission: 200, sales: 1300 };
const B = { commission: 21, sales: 180 };

describe("forwardsRepository (integration)", () => {
  it("monthly totals: exact figures, no fan-out, exclusions out, paid split", async () => {
    const rows = await repo.getMonthlyTotals(orgA.id, FROM, TO);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      month: "2026-12", bookings: 1, ...A, commissionPaid: 200, bookingsUnpaid: 0, lastUnpaidTravelDate: null,
    });
    const b = await repo.getMonthlyTotals(orgB.id, FROM, TO);
    expect(b).toHaveLength(1);
    expect(b[0]).toMatchObject({ bookings: 1, ...B, commissionPaid: 0, bookingsUnpaid: 1, lastUnpaidTravelDate: TRAVEL });
  });

  it("operator booking commission: only the main operator, org-isolated, no upsell, exclusions out", async () => {
    const a = await repo.getOperatorBookingCommission(orgA.id, FROM, TO);
    expect(a).toEqual([{ id: opMain.id, name: "Main Op", commission: 160 }]);
    const b = await repo.getOperatorBookingCommission(orgB.id, FROM, TO);
    expect(b).toEqual([{ id: opMain.id, name: "Main Op", commission: 10 }]);
  });

  it("operator upsell commission: own operator else the booking's, active only, org-isolated", async () => {
    const byId = (rows: Array<{ id: string | null; commission: number }>) => Object.fromEntries(rows.map((r) => [r.id, r.commission]));
    const a = await repo.getOperatorUpsellCommission(orgA.id, FROM, TO);
    expect(a).toHaveLength(2);
    expect(byId(a)).toEqual({ [opUpsell.id]: 25, [opMain.id]: 15 });
    const b = await repo.getOperatorUpsellCommission(orgB.id, FROM, TO);
    expect(byId(b)).toEqual({ [opUpsell.id]: 5, [opMain.id]: 6 });
  });

  it("agent totals: one booking, exact commission, only the org's own users", async () => {
    const a = await repo.getAgentTotals(orgA.id, FROM, TO);
    expect(a).toEqual([{ id: ann.id, name: expect.any(String), bookings: 1, commission: A.commission }]);
    const b = await repo.getAgentTotals(orgB.id, FROM, TO);
    expect(b).toEqual([{ id: bob.id, name: expect.any(String), bookings: 1, commission: B.commission }]);
  });

  it("list bookings (month and upcoming use it): one row, exact commission and sales, paid flag, org-isolated", async () => {
    const a = await repo.listBookings(orgA.id, FROM, TO);
    expect(a).toHaveLength(1);
    expect(a[0]).toMatchObject({ bookingId: mainBookingId, commission: A.commission, sales: A.sales, fullyPaid: true, operatorName: "Main Op", travelDate: TRAVEL });
    const b = await repo.listBookings(orgB.id, FROM, TO);
    expect(b).toHaveLength(1);
    expect(b[0]).toMatchObject({ commission: B.commission, sales: B.sales, fullyPaid: false });
    expect(b[0].bookingId).not.toBe(mainBookingId);
  });

  it("the date window is inclusive on both ends and excludes outside travel dates", async () => {
    expect(await repo.listBookings(orgA.id, TRAVEL, TRAVEL)).toHaveLength(1);
    expect(await repo.listBookings(orgA.id, "2027-02-11", TO)).toHaveLength(0);
    expect(await repo.listBookings(orgA.id, FROM, "2027-02-09")).toHaveLength(0);
  });

  it("in so far is the paid tick: org A's booking (ticked paid, upsell included) is all paid, org B's (no tick) all unpaid, whatever the payment date", async () => {
    const a = (await repo.getMonthlyTotals(orgA.id, FROM, TO))[0];
    expect(a.commissionPaid).toBe(a.commission);
    const b = (await repo.getMonthlyTotals(orgB.id, FROM, TO))[0];
    expect(b.commissionPaid).toBe(0);
    expect(b.commission).toBe(B.commission);
  });

  it("a booking with no package commission but line-item commission is included", async () => {
    const b = await deal(orgA.id, branchA.id, ann.id, { package_commission: null, travel_date: "2027-02-12" });
    await db.insert(booking_transfers).values({ booking_id: b.id, commission: "40.00" });
    const rows = await repo.listBookings(orgA.id, "2027-02-12", "2027-02-12");
    expect(rows).toHaveLength(1);
    expect(rows[0].commission).toBe(40);
  });

  it("an upsell counts in its booking's payment month whatever its added_at (added_at 2020 above)", async () => {
    const rows = await repo.getMonthlyTotals(orgA.id, FROM, TO);
    expect(rows[0].commission).toBe(200);
  });
});

describe("live booking on a switched-off deal (integration)", () => {
  it("a BOOKED booking on an inactive deal counts in the monthly totals; LOST, inactive booking and test deal still do not", async () => {
    // beforeEach already seeds the LOST, test and inactive-booking rows (excludedDeals) beside org A's rich booking.
    await deal(orgA.id, branchA.id, ann.id, { package_commission: "8000.00" }, { is_active: false });
    const rows = await repo.getMonthlyTotals(orgA.id, FROM, TO);
    expect(rows[0].bookings).toBe(2);
    expect(rows[0].commission).toBe(A.commission + 8000);
  });
});

describe("getShopBreakEvenTotals (integration)", () => {
  const be = (branchId: string, year: number, month: number, amount: string) =>
    db.insert(shopBreakEvenTable).values({ branchId, year, month, amount });

  it("sums active shops per month across the year boundary and leaves out other orgs, homeworker and inactive branches", async () => {
    const shop2 = await makeBranch(orgA.id, { name: "A2" });
    const homeworker = await makeBranch(orgA.id, { name: "HW", branchType: "homeworker" });
    const closed = await makeBranch(orgA.id, { name: "Closed", isActive: false });
    await be(branchA.id, 2026, 12, "1000.00");
    await be(shop2.id, 2026, 12, "500.50");
    await be(branchA.id, 2027, 1, "700.00");
    await be(branchA.id, 2027, 6, "999.00"); // outside the range
    await be(homeworker.id, 2026, 12, "50000.00");
    await be(closed.id, 2026, 12, "60000.00");
    await be(branchB.id, 2026, 12, "70000.00"); // another organisation

    const rows = await repo.getShopBreakEvenTotals(orgA.id, 202612, 202701);
    expect(rows).toHaveLength(2);
    expect(rows.find((r) => r.year === 2026 && r.month === 12)?.total).toBe(1500.5);
    expect(rows.find((r) => r.year === 2027 && r.month === 1)?.total).toBe(700);
  });

  it("returns nothing for an organisation with no break-even", async () => {
    expect(await repo.getShopBreakEvenTotals(orgA.id, 202612, 202711)).toEqual([]);
  });
});
