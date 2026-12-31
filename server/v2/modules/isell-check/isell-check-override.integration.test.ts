import { beforeEach, describe, expect, it, vi } from "vitest";
import { eq } from "drizzle-orm";
import { db } from "../../config/database";
import { bookingBalanceDueChanges, bookingBalanceState, booking as bookingTable, booking_transfers } from "@shared/schema";
import type { IsellBookingRead } from "@shared/isell-check/isell-reader.contract";
import { makeBooking, makeClient, makeOrg, makeTransaction, makeUser, truncateAll } from "../../test/factories";
import { balancesRepository } from "../balances/balances.repository";
import type { Scope } from "../../utils/scope";
import { isellCheckOverrideService } from "./isell-check-override.service";
import { isellCheckRepository } from "./isell-check.repository";
import { isellCheckService } from "./isell-check.service";

// DB-backed (needs the disposable test database; run with `npm run test:integration`).
// "Update from iSell" is one transaction: price, commission and due date change together or not at all.

let orgId: string;
let scope: Scope;
let bookingId: string;

const NOW = new Date("2026-12-30T10:00:00Z");
const read = (over: Partial<IsellBookingRead> = {}): IsellBookingRead => ({
  haysRef: "HAY-6435106",
  isellBookingId: "90666205",
  bookedOn: "2026-07-13",
  departureDate: "2027-08-25",
  bookingStatus: "Changed",
  dueDate: "2027-06-01",
  balanceDuePence: 240000,
  tradingName: "Tinas Travel Deals",
  receipts: [],
  refunds: [],
  totalCostPence: 240000,
  profitPence: 30000,
  ...over,
});

const row = async () => (await db.select().from(bookingTable).where(eq(bookingTable.id, bookingId)))[0];
const dueChanges = () => db.select().from(bookingBalanceDueChanges).where(eq(bookingBalanceDueChanges.bookingId, bookingId));
const check = async () => (await isellCheckRepository.latestForBooking(orgId, bookingId))!;

beforeEach(async () => {
  vi.restoreAllMocks();
  await truncateAll();
  const org = await makeOrg();
  orgId = org.id;
  const userId = (await makeUser({ orgId })).id;
  scope = { orgId, userId, orgRole: "org_admin" } as Scope;
  const client = await makeClient({ orgId });
  const deal = await makeTransaction({ user_id: userId, org_id: orgId, client_id: client.id, status: "on_booking", is_test: false });
  const b = await makeBooking({ transaction_id: deal.id, hays_ref: "HAY-6435106", travel_date: "2027-08-25", booking_status: "BOOKED", is_active: true, sales_price: "2000.00", discounts: "50.00", service_charge: "20.00", package_commission: "200.00", adult: 2, child: 0 });
  bookingId = b.id;
  await db.insert(booking_transfers).values({ booking_id: bookingId, cost: "100.00", commission: "40.00", is_included_in_package: false });
  await isellCheckService.submitFromReader(orgId, null, read(), new Date("2026-12-30T09:00:00Z"));
});

describe("Update from iSell", () => {
  it("makes the booking equal iSell, extras inside the total, and writes the due date history", async () => {
    const out = await isellCheckOverrideService.apply(scope, bookingId, (await check()).id, NOW);
    expect(await row()).toMatchObject({ sales_price: "2300.00", package_commission: "260.00", discounts: "0.00", service_charge: "0.00", price_per_person: "1200.00" });
    const [state] = await db.select().from(bookingBalanceState).where(eq(bookingBalanceState.bookingId, bookingId));
    expect(state).toMatchObject({ dueDateOverride: "2027-06-01", reminderCycle: 0 });
    expect(await dueChanges()).toEqual([expect.objectContaining({ toDate: "2027-06-01", reason: "Updated from iSell", clientTold: false })]);
    expect(out.override).toMatchObject({ available: false, block: "matches" });
    expect(out.comparison?.filter((l) => l.field === "total" || l.field === "commission").every((l) => !l.differs)).toBe(true);
  });

  it("a failure after the booking was written rolls all of it back", async () => {
    vi.spyOn(balancesRepository, "insertDueChange").mockRejectedValue(new Error("boom"));
    await expect(isellCheckOverrideService.apply(scope, bookingId, (await check()).id, NOW)).rejects.toThrow("boom");
    expect(await row()).toMatchObject({ sales_price: "2000.00", package_commission: "200.00", discounts: "50.00", service_charge: "20.00" });
    const [state] = await db.select().from(bookingBalanceState).where(eq(bookingBalanceState.bookingId, bookingId));
    expect(state?.dueDateOverride ?? null).toBeNull();
    expect(await dueChanges()).toEqual([]);
  });

  it("a newer check makes the shown one stale", async () => {
    const shown = (await check()).id;
    await isellCheckService.submitFromReader(orgId, null, read({ profitPence: 31000 }), NOW);
    await expect(isellCheckOverrideService.apply(scope, bookingId, shown, NOW)).rejects.toMatchObject({ statusCode: 409 });
    expect(await row()).toMatchObject({ sales_price: "2000.00" });
  });
});
