/**
 * Bookings targets are never typed: they are worked out from the profit target and a row's own
 * average profit per booking over the last 12 months. One definition, used by the server (so every
 * consumer agrees) and by the editor's live line.
 */

/** Guards against float noise: 400 / (400 / 3) must be 3, not 3.0000000000000004 rounded up to 4. */
const NOISE = 1e-9;

/** Bookings needed to make `profit` at `average` profit each, rounded UP to a whole booking; 0 stays 0. */
export function bookingsForProfit(profit: number, average: number): number {
  if (!(profit > 0) || !(average > 0)) return 0;
  return Math.ceil(profit / average - NOISE);
}

export interface DerivedBookingsTarget {
  /** Each month's profit target worked out on its own, rounded up. */
  months: number[];
  /** The year's profit target worked out as a whole, rounded up (may be a little less than the sum of the months). */
  year: number;
}

/** null when there is no profit target or no usable average (none, or not above 0). */
export function deriveBookingsTarget(profitMonths: readonly number[] | null, average: number | null): DerivedBookingsTarget | null {
  if (!profitMonths || average === null || !(average > 0)) return null;
  const total = profitMonths.reduce((s, m) => s + m, 0);
  if (!(total > 0)) return null;
  return { months: profitMonths.map((m) => bookingsForProfit(m, average)), year: bookingsForProfit(total, average) };
}
