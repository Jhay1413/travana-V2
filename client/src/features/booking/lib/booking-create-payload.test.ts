import { describe, expect, it } from "vitest";
import { defaultBookingFormValues, type BookingFormValues } from "@/features/booking/types/booking-form.types";
import { buildBookingCreatePayload } from "./booking-create-payload";

const types = [
  { id: "pt-hot", name: "Hot Tub Break" },
  { id: "pt-cruise", name: "Cruise Package" },
  { id: "pt-pkg", name: "Package Holiday" },
  { id: "pt-hotel", name: "Hotel Only" },
  { id: "pt-flight", name: "Flight Only" },
];

const fixture = (over: Partial<BookingFormValues> = {}): BookingFormValues => ({
  ...defaultBookingFormValues,
  packageType: "pt-pkg",
  quoteTitle: "Lanzarote week",
  travelDate: "2026-07-01",
  nights: 7,
  transferType: "Private Transfer",
  accommodationId: "acc1",
  outboundDepartAirportId: "a1",
  outboundArriveAirportId: "a2",
  outboundDepartDate: "2026-07-01",
  inboundDepartAirportId: "a2",
  inboundArriveAirportId: "a1",
  inboundDepartDate: "2026-07-08",
  ...over,
});

const bookingOf = (values: BookingFormValues) =>
  buildBookingCreatePayload(values, "client1", "user1", types).booking as unknown as Record<string, unknown>;

describe("buildBookingCreatePayload", () => {
  it("Package Holiday keeps flights, hotel and transfer type", () => {
    const b = bookingOf(fixture());
    expect(b.outboundFlight).toBeDefined();
    expect(b.inboundFlight).toBeDefined();
    expect(b.primaryAccommodation).toBeDefined();
    expect(b.transfer_type).toBe("Private Transfer");
    expect(b.num_of_nights).toBe(7);
  });

  it("Hotel Only leaves flights and transfer type out", () => {
    const b = bookingOf(fixture({ packageType: "pt-hotel", starRating: "4" }));
    for (const key of ["outboundFlight", "inboundFlight", "outboundConnectingLegs", "inboundConnectingLegs", "transfer_type"]) {
      expect(b).not.toHaveProperty(key);
    }
    expect((b.primaryAccommodation as Record<string, unknown>).star_rating).toBe(4);
  });

  it("Hotel Only with a Flight extra keeps the flights", () => {
    const b = bookingOf(fixture({ packageType: "pt-hotel", flightExtra: true }));
    expect(b.outboundFlight).toBeDefined();
    expect(b.inboundFlight).toBeDefined();
  });

  it("Flight Only leaves the hotel out and derives nights; one-way also leaves the return out", () => {
    const withReturn = bookingOf(fixture({ packageType: "pt-flight" }));
    expect(withReturn).not.toHaveProperty("primaryAccommodation");
    expect(withReturn.num_of_nights).toBe(7);
    const oneWay = bookingOf(fixture({ packageType: "pt-flight", inboundDepartAirportId: "", inboundArriveAirportId: "", inboundDepartDate: "" }));
    expect(oneWay).not.toHaveProperty("inboundFlight");
    expect(oneWay.num_of_nights).toBe(0);
  });

  it("Hot Tub Break and Cruise Package are unchanged", () => {
    const hot = bookingOf(fixture({ packageType: "pt-hot", lodgeId: "l1", pets: 2 }));
    expect(hot.lodge_id).toBe("l1");
    expect(hot.pets).toBe(2);
    expect(hot.primaryAccommodation).toBeUndefined();
    const cruise = bookingOf(fixture({ packageType: "pt-cruise", cruiseLine: "P&O" }));
    expect(cruise.outboundFlight).toBeDefined();
    expect(cruise.cruiseLine).toBe("P&O");
    expect(bookingOf(fixture({ packageType: "pt-cruise", cruiseOnly: true })).outboundFlight).toBeUndefined();
  });

  it("with the package types not loaded nothing is dropped", () => {
    const b = buildBookingCreatePayload(fixture({ packageType: "pt-flight" }), "c", "u", undefined).booking as unknown as Record<string, unknown>;
    expect(b.primaryAccommodation).toBeDefined();
    expect(b.outboundFlight).toBeDefined();
    expect(b.transfer_type).toBe("Private Transfer");
  });
});

describe("pending catalogue on create", () => {
  const entries = [{ token: "h1", kind: "hotel" as const, name: "Hotel Test Sol", destinationId: "d", countryId: "c", resortId: "r" }];
  it("carries the new hotel / resort / room type proposals and the pending ids in the rows (the server adds them in the same save)", () => {
    const values = fixture({ accommodationId: "new:h1", roomType: "new:t1" });
    const payload = buildBookingCreatePayload(values, "client-1", "user-1", types, entries);
    expect(payload.booking).toMatchObject({ pendingCatalogue: entries, primaryAccommodation: { accomodation_id: "new:h1", room_type: "new:t1" } });
  });
  it("sends no pendingCatalogue key when nothing is proposed", () => {
    expect("pendingCatalogue" in buildBookingCreatePayload(fixture(), "client-1", "user-1", types).booking).toBe(false);
  });
  it("a pending hotel on an extra accommodation row stays in the row", () => {
    const row = { bookingRef: "5550011", tourOperatorId: "", accommodationId: "new:h1", boardBasisId: "", roomType: "new:t1", checkInDate: "2027-05-09", checkInTime: "15:00", noOfNights: 2, cost: 0, commission: 0, isIncludedInPackage: true, cruiseStay: "pre" as const };
    const payload = buildBookingCreatePayload(fixture({ extraAccommodations: [row] }), "client-1", "user-1", types, entries);
    expect(payload.booking.extraAccommodations?.[0]).toMatchObject({ accomodation_id: "new:h1", room_type: "new:t1", cost: "0", commission: "0", is_included_in_package: true });
  });
});
