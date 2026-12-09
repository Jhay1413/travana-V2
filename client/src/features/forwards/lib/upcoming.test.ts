import { describe, expect, it } from "vitest";
import { buildUpcoming, lastPaymentMonth, tripText } from "./upcoming";
import { bookingRow } from "./test-data";

const resp = (bookings = [bookingRow()], totals = { bookings: 1, commission: 312, bookingsUnpaid: 0 }) => ({ days: 14, from: "2026-12-10", to: "2026-12-24", bookings, totals });

describe("buildUpcoming", () => {
  it("maps a row", () => {
    const m = buildUpcoming(resp());
    expect(m.empty).toBe(false);
    expect(m.rows[0]).toEqual({
      bookingId: "b1",
      href: "/clients/c1?holiday=booking:b1",
      paidOn: "Fri 11 Dec",
      who: "The Hendersons",
      trip: "Lanzarote, departs Fri 5 Feb",
      operator: "TUI",
      commission: "£312",
      fullyPaid: true,
    });
  });
  it("writes the subtitle with plurals", () => {
    expect(buildUpcoming(resp(undefined, { bookings: 5, commission: 1941, bookingsUnpaid: 2 })).subtitle).toBe("£1,941 from 5 bookings · 2 not marked fully paid");
    expect(buildUpcoming(resp(undefined, { bookings: 1, commission: 312, bookingsUnpaid: 0 })).subtitle).toBe("£312 from 1 booking · 0 not marked fully paid");
  });
  it("opens the month of the last payment date, or nothing when empty", () => {
    expect(lastPaymentMonth([{ paymentDate: "2026-12-30" }, { paymentDate: "2027-01-02" }, { paymentDate: "2026-12-31" }])).toBe("2027-01");
    expect(lastPaymentMonth([{ paymentDate: "2026-12-11" }])).toBe("2026-12");
    expect(lastPaymentMonth([])).toBeNull();
  });
  it("is empty when there are no bookings", () => {
    expect(buildUpcoming(resp([], { bookings: 0, commission: 0, bookingsUnpaid: 0 })).empty).toBe(true);
  });
  it("falls back for missing destination and operator", () => {
    expect(tripText({ destination: null, title: "Sun break", travelDate: "2027-02-05" })).toBe("Sun break, departs Fri 5 Feb");
    expect(tripText({ destination: " ", title: null, travelDate: "2027-02-05" })).toBe("Departs Fri 5 Feb");
    expect(buildUpcoming(resp([bookingRow({ operatorName: null })])).rows[0].operator).toBe("Not set");
  });
  it("links client-less bookings to the booking page", () => {
    expect(buildUpcoming(resp([bookingRow({ clientId: "" })])).rows[0].href).toBe("/bookings/b1");
  });
});
