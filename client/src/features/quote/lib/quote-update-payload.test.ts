import { describe, expect, it } from "vitest";
import { defaultQuoteFormValues, type QuoteFormValues } from "@/features/quote/types/quote-form.types";
import { buildQuoteUpdatePayload } from "./quote-update-payload";

const typesAll = [
  { id: "pt-hot", name: "Hot Tub Break" },
  { id: "pt-cruise", name: "Cruise Package" },
];

const types = [
  ...typesAll,
  { id: "pt-pkg", name: "Package Holiday" },
  { id: "pt-hotel", name: "Hotel Only" },
  { id: "pt-flight", name: "Flight Only" },
];

const fixture = (over: Partial<QuoteFormValues> = {}): QuoteFormValues => ({
  ...defaultQuoteFormValues,
  packageType: "pt-pkg",
  quoteTitle: "Lanzarote week",
  travelDate: "2026-07-01",
  nights: 7,
  price: 1000,
  commission: 100,
  transferType: "Private Transfer",
  flightMeals: "Yes",
  preBookedSeats: "2A",
  country: "c1",
  destination: "d1",
  resort: "r1",
  accommodationId: "acc1",
  boardBasisId: "b1",
  roomType: "rt1",
  checkInDate: "2026-07-01",
  checkInTime: "15:00",
  outboundDepartAirportId: "a1",
  outboundArriveAirportId: "a2",
  outboundDepartDate: "2026-07-01",
  outboundDepartTime: "07:00",
  outboundFlightNumber: "BA1",
  inboundDepartAirportId: "a2",
  inboundArriveAirportId: "a1",
  inboundDepartDate: "2026-07-08",
  inboundDepartTime: "18:30",
  ...over,
});

const outbound = {
  departing_airport_id: "a1",
  arrival_airport_id: "a2",
  departure_date_time: "2026-07-01T07:00:00",
  arrival_date_time: null,
  flight_number: "BA1",
};
const inbound = {
  departing_airport_id: "a2",
  arrival_airport_id: "a1",
  departure_date_time: "2026-07-08T18:30:00",
  arrival_date_time: null,
  flight_number: null,
};

describe("buildQuoteUpdatePayload", () => {
  it("Package Holiday payload is unchanged (regression)", () => {
    expect(buildQuoteUpdatePayload(fixture(), types)).toStrictEqual({
      holiday_type_id: "pt-pkg",
      title: "Lanzarote week",
      quote_ref: null,
      lead_source: null,
      quote_status: "draft",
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
      country: "c1",
      destination: "d1",
      resort: "r1",
      not_for_social: false,
      outboundFlight: outbound,
      inboundFlight: inbound,
      outboundConnectingLegs: [],
      inboundConnectingLegs: [],
      primaryAccommodation: {
        accomodation_id: "acc1",
        board_basis_id: "b1",
        room_type: "rt1",
        no_of_nights: 7,
        check_in_date_time: "2026-07-01T15:00:00",
      },
      pets: 0,
      transfers: [],
      carHires: [],
      attractionTickets: [],
      loungePasses: [],
      airportParkings: [],
      extraAccommodations: [],
      tags: [],
    });
  });

  describe("Hotel Only", () => {
    it("without a Flight extra deletes the flights and clears hidden fields", () => {
      const p = buildQuoteUpdatePayload(fixture({ packageType: "pt-hotel", starRating: "4" }), types);
      expect(p.outboundFlight).toBeNull();
      expect(p.inboundFlight).toBeNull();
      expect(p.outboundConnectingLegs).toEqual([]);
      expect(p.inboundConnectingLegs).toEqual([]);
      expect(p.transfer_type).toBe("None");
      expect(p.pre_booked_seats).toBeNull();
      expect(p.flight_meals).toBe(false);
      expect(p.primaryAccommodation).toEqual({
        accomodation_id: "acc1",
        board_basis_id: "b1",
        room_type: "rt1",
        no_of_nights: 7,
        check_in_date_time: "2026-07-01T15:00:00",
        star_rating: 4,
      });
      expect(p.country).toBe("c1");
    });

    it("clears the star rating with null when it is unset", () => {
      const p = buildQuoteUpdatePayload(fixture({ packageType: "pt-hotel", starRating: "" }), types);
      expect((p.primaryAccommodation as Record<string, unknown>).star_rating).toBeNull();
    });

    it("with a Flight extra sends the flights, inbound null when empty", () => {
      const p = buildQuoteUpdatePayload(
        fixture({ packageType: "pt-hotel", flightExtra: true, inboundDepartAirportId: "", inboundArriveAirportId: "", inboundDepartDate: "", inboundDepartTime: "" }),
        types,
      );
      expect(p.outboundFlight).toEqual(outbound);
      expect(p.inboundFlight).toBeNull();
      expect(p.inboundConnectingLegs).toEqual([]);
      expect(p.preBookedSeats).toBeUndefined();
      expect(p.pre_booked_seats).toBe("2A");
      expect(p.flight_meals).toBe(true);
      expect(p.transfer_type).toBe("None");
    });

    it("with a Flight extra and a return sends both directions", () => {
      const p = buildQuoteUpdatePayload(fixture({ packageType: "pt-hotel", flightExtra: true }), types);
      expect(p.outboundFlight).toEqual(outbound);
      expect(p.inboundFlight).toEqual(inbound);
    });
  });

  describe("Flight Only", () => {
    it("with a return removes the hotel, derives nights and keeps country and destination", () => {
      const p = buildQuoteUpdatePayload(fixture({ packageType: "pt-flight", nights: 7 }), types);
      expect(p.primaryAccommodation).toBeNull();
      expect(p.outboundFlight).toEqual(outbound);
      expect(p.inboundFlight).toEqual(inbound);
      expect(p.num_of_nights).toBe(7);
      expect(p.transfer_type).toBe("None");
      expect(p.country).toBe("c1");
      expect(p.destination).toBe("d1");
      expect(p.resort).toBe("r1");
      expect(p.flight_meals).toBe(true);
      expect(p.pre_booked_seats).toBe("2A");
    });

    it("derives nights from the flight dates, not the hidden nights value", () => {
      const p = buildQuoteUpdatePayload(fixture({ packageType: "pt-flight", nights: 7, inboundDepartDate: "2026-07-04" }), types);
      expect(p.num_of_nights).toBe(3);
    });

    it("one-way sends the outbound only, deletes the return and saves 0 nights", () => {
      const p = buildQuoteUpdatePayload(
        fixture({ packageType: "pt-flight", inboundDepartAirportId: "", inboundArriveAirportId: "", inboundDepartDate: "", inboundDepartTime: "" }),
        types,
      );
      expect(p.outboundFlight).toEqual(outbound);
      expect(p.inboundFlight).toBeNull();
      expect(p.inboundConnectingLegs).toEqual([]);
      expect(p.num_of_nights).toBe(0);
    });
  });

  describe("existing records of the new kinds", () => {
    it("existing Flight Only with a legacy hotel, price-only edit: hidden sections are left alone", () => {
      const opened = fixture({ packageType: "pt-flight", inboundDepartAirportId: "", inboundArriveAirportId: "", inboundDepartDate: "", inboundDepartTime: "" });
      const p = buildQuoteUpdatePayload({ ...opened, price: 1200 }, types, opened);
      expect(p).not.toHaveProperty("primaryAccommodation");
      expect(p).not.toHaveProperty("transfer_type");
      expect(p).not.toHaveProperty("num_of_nights");
      expect(p).not.toHaveProperty("inboundFlight");
      expect(p.sales_price).toBe("1200");
      expect(p.country).toBe("c1");
      expect(p.outboundFlight).toEqual(outbound);
    });

    it("existing Hotel Only with flight rows, reopened (extra seeded) and saved: flights are not deleted", () => {
      const opened = fixture({ packageType: "pt-hotel" });
      const seeded = { ...opened, flightExtra: true };
      const p = buildQuoteUpdatePayload(seeded, types, opened);
      expect(p.outboundFlight).toEqual(outbound);
      expect(p.inboundFlight).toEqual(inbound);
      expect(p).not.toHaveProperty("transfer_type");
    });

    it("switching a saved Package to Flight Only in this session still clears the hotel", () => {
      const opened = fixture();
      const p = buildQuoteUpdatePayload({ ...opened, packageType: "pt-flight" }, types, opened);
      expect(p.primaryAccommodation).toBeNull();
      expect(p.transfer_type).toBe("None");
      expect(p.resort).toBe("r1");
    });
  });

  describe("other holiday types are unchanged (regression)", () => {
    it("Hot Tub Break", () => {
      const p = buildQuoteUpdatePayload(fixture({ packageType: "pt-hot", lodgeId: "l1", parkId: "pk1", pets: 1 }), types);
      expect(p).not.toHaveProperty("outboundFlight");
      expect(p).not.toHaveProperty("primaryAccommodation");
      expect(p).toMatchObject({ lodge_id: "l1", pets: 1, pre_booked_seats: null, flight_meals: false, transfer_type: "Private Transfer", num_of_nights: 7 });
    });

    it("Cruise Package", () => {
      const p = buildQuoteUpdatePayload(fixture({ packageType: "pt-cruise", cruiseLine: "P&O", shipName: "Iona", cruiseOnly: false, preCruiseStay: 2 }), types);
      expect(p.outboundFlight).toEqual(outbound);
      expect(p.inboundFlight).toEqual(inbound);
      expect(p.primaryAccommodation).toBeDefined();
      expect(p).toMatchObject({ cruiseLine: "P&O", shipName: "Iona", cruiseOnly: false, preCruiseStay: 2, transfer_type: "Private Transfer" });
    });

    it("Cruise Package, cruise only: no flights", () => {
      const p = buildQuoteUpdatePayload(fixture({ packageType: "pt-cruise", cruiseOnly: true, cruiseLine: "P&O" }), types);
      expect(p).not.toHaveProperty("outboundFlight");
      expect(p).not.toHaveProperty("inboundFlight");
      expect(p.cruiseOnly).toBe(true);
    });
  });

  it("with the package types not loaded no section key is nulled", () => {
    const p = buildQuoteUpdatePayload(fixture({ packageType: "pt-flight" }), undefined);
    for (const key of ["outboundFlight", "inboundFlight", "primaryAccommodation", "outboundConnectingLegs", "inboundConnectingLegs"]) {
      expect(p[key]).not.toBeNull();
    }
    expect(p.transfer_type).toBe("Private Transfer");
  });
});
