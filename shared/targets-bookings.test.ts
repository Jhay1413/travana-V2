import { describe, expect, it } from "vitest";
import { bookingsForProfit, deriveBookingsTarget } from "./targets-bookings";

describe("bookingsForProfit", () => {
  it("rounds up to a whole booking and keeps 0 at 0", () => {
    expect(bookingsForProfit(15000, 150)).toBe(100);
    expect(bookingsForProfit(15001, 150)).toBe(101);
    expect(bookingsForProfit(1, 150)).toBe(1);
    expect(bookingsForProfit(0, 150)).toBe(0);
  });
  it("is not pushed up by float noise (400 over 3 bookings at 400/3 each is 3, not 4)", () => {
    expect(bookingsForProfit(400, 400 / 3)).toBe(3);
    expect(bookingsForProfit(0.3, 0.1)).toBe(3);
  });
  it("gives 0 for a profit or average that is not above 0", () => {
    expect(bookingsForProfit(-5, 100)).toBe(0);
    expect(bookingsForProfit(500, 0)).toBe(0);
    expect(bookingsForProfit(500, -20)).toBe(0);
  });
});

describe("deriveBookingsTarget", () => {
  const months = (n: number) => Array<number>(12).fill(n);
  it("works each month and the year on their own: the year may be less than the sum of the months", () => {
    const d = deriveBookingsTarget(months(1000), 150);
    expect(d?.months).toEqual(months(7)); // 6.67 each, rounded up
    expect(d?.year).toBe(80); // 12,000 / 150, not 84
  });
  it("a zero month stays zero", () => {
    expect(deriveBookingsTarget([0, 1500, ...Array<number>(10).fill(0)], 150)).toEqual({ months: [0, 10, ...Array<number>(10).fill(0)], year: 10 });
  });
  it("is null without a profit target or without a usable average", () => {
    expect(deriveBookingsTarget(null, 150)).toBeNull();
    expect(deriveBookingsTarget(months(0), 150)).toBeNull();
    expect(deriveBookingsTarget(months(100), null)).toBeNull();
    expect(deriveBookingsTarget(months(100), 0)).toBeNull();
    expect(deriveBookingsTarget(months(100), -10)).toBeNull();
  });
});
