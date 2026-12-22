import { describe, expect, it } from "vitest";
import { defaultBookingFormValues, type BookingFormValues } from "@/features/booking/types/booking-form.types";
import { buildBookingUpdatePayload } from "./booking-update-payload";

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
  price: 1000,
  commission: 100,
  transferType: "Private Transfer",
  flightMeals: "Yes",
  preBookedSeats: "2A",
  accommodationId: "acc1",
  boardBasisId: "b1",
  roomType: "rt1",
  checkInDate: "2026-07-01",
  checkInTime: "15:00",
  outboundDepartAirportId: "a1",
  outboundArriveAirportId: "a2",
  outboundDepartDate: "2026-07-01",
  inboundDepartAirportId: "a2",
  inboundArriveAirportId: "a1",
  inboundDepartDate: "2026-07-08",
  ...over,
});

const oneWay = { inboundDepartAirportId: "", inboundArriveAirportId: "", inboundDepartDate: "" };

describe("buildBookingUpdatePayload", () => {
  it("Package Holiday payload is unchanged (regression)", () => {
    expect(buildBookingUpdatePayload(fixture(), types)).toStrictEqual({
      holiday_type_id: "pt-pkg",
      booking_status: "BOOKED",
      title: "Lanzarote week",
      main_tour_operator_id: null,
      travel_date: "2026-07-01",
      num_of_nights: 7,
      adult: 2,
      child: 0,
      infant: 0,
      childAges: [],
      transfer_type: "Private Transfer",
      pre_booked_seats: "2A",
      flight_meals: true,
      sales_price: "1000",
      package_commission: "100",
      discounts: "0",
      service_charge: "0",
      price_per_person: "0",
      outboundFlight: {
        departing_airport_id: "a1",
        arrival_airport_id: "a2",
        departure_date_time: "2026-07-01T00:00:00",
        arrival_date_time: null,
        flight_number: null,
      },
      inboundFlight: {
        departing_airport_id: "a2",
        arrival_airport_id: "a1",
        departure_date_time: "2026-07-08T00:00:00",
        arrival_date_time: null,
        flight_number: null,
      },
      primaryAccommodation: {
        accomodation_id: "acc1",
        board_basis_id: "b1",
        room_type: "rt1",
        no_of_nights: 7,
        check_in_date_time: "2026-07-01T15:00:00",
      },
      transfers: [],
      carHires: [],
      attractionTickets: [],
      loungePasses: [],
      airportParkings: [],
      extraAccommodations: [],
    });
  });

  it("Hotel Only without a Flight extra deletes flights (no connecting legs on bookings)", () => {
    const p = buildBookingUpdatePayload(fixture({ packageType: "pt-hotel", starRating: "3" }), types);
    expect(p.outboundFlight).toBeNull();
    expect(p.inboundFlight).toBeNull();
    expect(p).not.toHaveProperty("outboundConnectingLegs");
    expect(p).not.toHaveProperty("inboundConnectingLegs");
    expect(p.transfer_type).toBe("None");
    expect(p.pre_booked_seats).toBeNull();
    expect(p.flight_meals).toBe(false);
    expect((p.primaryAccommodation as Record<string, unknown>).star_rating).toBe(3);
  });

  it("Hotel Only with a Flight extra sends flights, inbound null when empty", () => {
    const p = buildBookingUpdatePayload(fixture({ packageType: "pt-hotel", flightExtra: true, ...oneWay }), types);
    expect(p.outboundFlight).toMatchObject({ departing_airport_id: "a1" });
    expect(p.inboundFlight).toBeNull();
    expect(p.flight_meals).toBe(true);
  });

  it("Flight Only removes the hotel and derives nights", () => {
    const p = buildBookingUpdatePayload(fixture({ packageType: "pt-flight" }), types);
    expect(p.primaryAccommodation).toBeNull();
    expect(p.num_of_nights).toBe(7);
    expect(p.transfer_type).toBe("None");
    expect(p.inboundFlight).toMatchObject({ departing_airport_id: "a2" });
  });

  it("Flight Only one-way deletes the return and saves 0 nights", () => {
    const p = buildBookingUpdatePayload(fixture({ packageType: "pt-flight", ...oneWay }), types);
    expect(p.inboundFlight).toBeNull();
    expect(p.num_of_nights).toBe(0);
  });

  it("existing Flight Only booking, price-only edit: hidden sections are left alone", () => {
    const opened = fixture({ packageType: "pt-flight", ...oneWay });
    const p = buildBookingUpdatePayload({ ...opened, price: 900 }, types, opened);
    for (const key of ["primaryAccommodation", "transfer_type", "num_of_nights", "inboundFlight"]) expect(p).not.toHaveProperty(key);
    expect(p.sales_price).toBe("900");
  });

  it("existing Hotel Only booking with flight rows, reopened and saved: flights are not deleted", () => {
    const opened = fixture({ packageType: "pt-hotel" });
    const p = buildBookingUpdatePayload({ ...opened, flightExtra: true }, types, opened);
    expect(p.outboundFlight).toMatchObject({ departing_airport_id: "a1" });
    expect(p.inboundFlight).toMatchObject({ departing_airport_id: "a2" });
  });

  it("Hot Tub Break and Cruise Package are unchanged", () => {
    const hot = buildBookingUpdatePayload(fixture({ packageType: "pt-hot", lodgeId: "l1", pets: 2 }), types);
    expect(hot).not.toHaveProperty("outboundFlight");
    expect(hot).not.toHaveProperty("primaryAccommodation");
    expect(hot).toMatchObject({ lodge_id: "l1", pets: 2, transfer_type: "Private Transfer" });
    const cruise = buildBookingUpdatePayload(fixture({ packageType: "pt-cruise", cruiseLine: "P&O" }), types);
    expect(cruise.outboundFlight).toBeDefined();
    expect(cruise.cruiseLine).toBe("P&O");
    const cruiseOnly = buildBookingUpdatePayload(fixture({ packageType: "pt-cruise", cruiseOnly: true }), types);
    expect(cruiseOnly).not.toHaveProperty("outboundFlight");
  });

  it("with the package types not loaded no section key is nulled", () => {
    const p = buildBookingUpdatePayload(fixture({ packageType: "pt-flight" }), undefined);
    for (const key of ["outboundFlight", "inboundFlight", "primaryAccommodation"]) expect(p[key]).not.toBeNull();
    expect(p.transfer_type).toBe("Private Transfer");
  });
});

describe("pending catalogue on update", () => {
  const entries = [{ token: "t1", kind: "roomType" as const, name: "Double" }];
  it("carries the proposals, and none when nothing is proposed", () => {
    expect(buildBookingUpdatePayload(fixture(), types, undefined, entries)).toMatchObject({ pendingCatalogue: entries });
    expect("pendingCatalogue" in buildBookingUpdatePayload(fixture(), types)).toBe(false);
  });
});
