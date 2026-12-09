/** Profit per booking; 0 when there are no bookings. */
export function perBooking(profit: number, bookings: number): number {
  return bookings > 0 ? profit / bookings : 0;
}

/**
 * Bookings created in a window over deals quoted in the same window (not a
 * cohort), so a busy day can exceed 100% - clamp it. 0 when nothing was quoted.
 */
export function closeRatePercent(bookings: number, quotedDeals: number): number {
  return quotedDeals > 0 ? Math.min(100, (bookings / quotedDeals) * 100) : 0;
}

