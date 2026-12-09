import { expect } from "vitest";
import { renderWhere, whereCalls } from "./capture-db";

/**
 * Asserts the "live booking" rule (utils/live-booking.ts) on every captured WHERE clause that is about
 * bookings. Every clause that reads booking_status must carry the full rule, and none may require the
 * DEAL's is_active flag (a lost quote or enquiry switches the deal off; a live booking must still count).
 *
 * `minClauses` guards against the test silently seeing nothing: it is the number of booking-based
 * queries the call under test is expected to run.
 */
export function expectLiveBookingRule(minClauses: number): void {
  const texts = whereCalls.map((_, i) => renderWhere(i).text);
  // Quote-side clauses carry the open-quote sub-select (expectOpenQuoteRule), not the booking rule.
  const bookingClauses = texts.filter((t) => t.includes('"booking_table"."booking_status"') && !t.includes('NOT EXISTS (SELECT 1 FROM "booking_table"'));
  expect(bookingClauses.length).toBeGreaterThanOrEqual(minClauses);
  for (const t of bookingClauses) {
    // LOST is out; NULL status counts as live.
    expect(t).toContain(`"booking_table"."booking_status" is null or "booking_table"."booking_status" <> 'LOST'`);
    // A not-active booking is out; NULL is_active counts as active.
    expect(t).toContain('"booking_table"."is_active" IS NULL OR "booking_table"."is_active" = true');
    // Test deals never count.
    expect(t).toContain('"transaction"."is_test" IS NOT TRUE');
    // The deal's flag must not remove a live booking.
    expect(t).not.toContain('"transaction"."is_active"');
  }
}

/**
 * Every captured WHERE clause that filters on an open quote (status not BOOKED / BOOKING_CONFIRMED) must also
 * exclude quotes on a deal that already has a live booking.
 */
export function expectOpenQuoteRule(minClauses: number): void {
  const texts = whereCalls.map((_, i) => renderWhere(i).text);
  const open = texts.filter((t) => t.includes("'BOOKING_CONFIRMED'"));
  expect(open.length).toBeGreaterThanOrEqual(minClauses);
  for (const t of open) {
    expect(t).toContain('NOT EXISTS (SELECT 1 FROM "booking_table" WHERE "booking_table"."transaction_id" = "transaction"."id"');
    expect(t).toContain(`"booking_table"."booking_status" <> 'LOST'`);
  }
}
