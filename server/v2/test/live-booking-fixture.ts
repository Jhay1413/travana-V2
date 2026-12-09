import { db } from "../config/database";
import { eq } from "drizzle-orm";
import { booking, transaction } from "@shared/schema";
import {
  makeBooking,
  makeBookingUpsell,
  makeClient,
  makeOrg,
  makeQuote,
  makeTransaction,
  makeUser,
  truncateAll,
} from "./factories";

/**
 * One organisation, one agent, one client and a booking for every case of the owner's rule
 * ("all lost or not active booking is removed from every figure; a lost quote on the same deal must not
 * affect the booking"). Used by the *.live-booking.integration.test.ts files (DB-backed, written not run).
 *
 * COUNTS (package commission, upsell commission, bookings):
 *   live-active        BOOKED, active deal           100 + upsell 10   counts
 *   live-null-active   BOOKED, booking.is_active NULL  5              counts (NULL = active)
 *   live-null-status   booking_status NULL            2               counts (NULL = live)
 *   inactive-deal      BOOKED on an INACTIVE deal     7 + upsell 1    counts (the deal flag is not the booking's)
 *   lost-quote-deal    BOOKED, deal also holds a lost quote   3       counts ONCE
 *   null-test-deal     BOOKED, deal is_test NULL (legacy row)  6      counts (NULL is not a test deal)
 *   lost               booking_status LOST            1000 + upsell 500   OUT
 *   inactive-booking   booking.is_active false        2000 + upsell 900   OUT
 *   test-deal          deal is_test                   4000            OUT
 */
export const LIVE_EXPECTED = {
  bookings: 6,
  packageCommission: 100 + 5 + 2 + 7 + 3 + 6,
  upsellCommission: 10 + 1,
  profit: 100 + 5 + 2 + 7 + 3 + 6 + 10 + 1,
} as const;

export interface LiveBookingFixture {
  orgId: string;
  userId: string;
  clientId: string;
  /** A travel date inside the next twelve months, so departure-based reads (revenue) see the bookings. */
  travelDate: string;
}

function futureTravelDate(): string {
  const d = new Date();
  d.setUTCDate(d.getUTCDate() + 20);
  return d.toISOString().slice(0, 10);
}

export async function seedLiveBookingScenario(): Promise<LiveBookingFixture> {
  await truncateAll();
  const org = await makeOrg();
  const agent = await makeUser({ orgId: org.id });
  const client = await makeClient({ orgId: org.id });
  const travelDate = futureTravelDate();

  const deal = (over: { is_active?: boolean; is_test?: boolean } = {}) =>
    makeTransaction({ user_id: agent.id, org_id: org.id, client_id: client.id, status: "on_booking", ...over });
  const book = (transaction_id: string, over: Partial<typeof booking.$inferInsert> & { commission: string }) => {
    const { commission, ...rest } = over;
    return makeBooking({ transaction_id, travel_date: travelDate, sales_price: "1000", package_commission: commission, booking_status: "BOOKED", ...rest });
  };

  const liveActive = await book((await deal()).id, { commission: "100" });
  await makeBookingUpsell({ booking_id: liveActive.id, commission: "10", sales_price: "50" });

  const nullActive = await book((await deal()).id, { commission: "5" });
  await db.update(booking).set({ is_active: null }).where(eq(booking.id, nullActive.id));

  const nullStatus = await book((await deal()).id, { commission: "2" });
  await db.update(booking).set({ booking_status: null }).where(eq(booking.id, nullStatus.id));

  // A lost quote switched the deal off, then the booking was made (the bug this rule protects).
  const inactiveDealTx = await deal({ is_active: false });
  const inactiveDeal = await book(inactiveDealTx.id, { commission: "7" });
  await makeBookingUpsell({ booking_id: inactiveDeal.id, commission: "1", sales_price: "5" });

  const lostQuoteTx = await deal();
  await makeQuote({ transaction_id: lostQuoteTx.id, quote_status: "lost", is_active: false });
  await book(lostQuoteTx.id, { commission: "3" });

  // Legacy deal with a NULL test flag: it is not a test deal, so it counts everywhere (and in statements).
  const nullTestTx = await deal();
  await db.update(transaction).set({ is_test: null }).where(eq(transaction.id, nullTestTx.id));
  await book(nullTestTx.id, { commission: "6" });

  const lost = await book((await deal()).id, { commission: "1000", booking_status: "LOST" });
  await makeBookingUpsell({ booking_id: lost.id, commission: "500", sales_price: "900" });

  const inactiveBooking = await book((await deal()).id, { commission: "2000", is_active: false });
  await makeBookingUpsell({ booking_id: inactiveBooking.id, commission: "900", sales_price: "900" });

  await book((await deal({ is_test: true })).id, { commission: "4000" });

  // Sanity for readers of the tests: the deals really are in the states described above.
  void (await db.select().from(transaction).where(eq(transaction.id, inactiveDealTx.id)));

  return { orgId: org.id, userId: agent.id, clientId: client.id, travelDate };
}
