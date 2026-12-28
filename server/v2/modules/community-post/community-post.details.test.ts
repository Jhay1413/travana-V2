import { describe, it, expect } from "vitest";
import type { CommunityPost } from "@shared/schema";
import { addNights, buildPostDetails, collectDetailIds, emptyDetailNames } from "./community-post.details";

const U = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const post = (over: Record<string, unknown> = {}) =>
  ({
    id: "c1", title: "T", destination: "Majorca", country: "Spain", hotel_name: "Hotel Sol", tour_operator: "Jet2 Holidays", departure_airport: "Manchester",
    board_basis: "All Inclusive", nights: 7, travel_date: "2027-06-01", form_values: null, ...over,
  }) as unknown as CommunityPost;

function names() {
  const n = emptyDetailNames();
  n.packageTypes.set(U(1), "Package Holiday");
  n.operators.set(U(2), "TUI");
  n.boardBasis.set(U(3), "Half Board");
  n.roomTypes.set(U(4), "Sea view double");
  n.airports.set(U(5), { code: "MAN", name: "Manchester" });
  n.airports.set(U(6), { code: "PMI", name: "Palma" });
  n.accommodations.set(U(7), { name: "Grand Hotel", starRating: 4, resort: "Alcudia", destination: "Majorca", countryId: U(8) });
  n.countries.set(U(8), "Spain");
  return n;
}

describe("collectDetailIds", () => {
  it("is empty for a scraped deal", () => {
    expect(collectDetailIds(null).airports).toEqual([]);
  });
  it("keeps only uuids, once each, including connecting legs", () => {
    const ids = collectDetailIds({
      packageType: U(1), roomType: "free text", outboundDepartAirportId: U(5), outboundArriveAirportId: U(6),
      outboundConnectingLegs: [{ departAirportId: U(5), arriveAirportId: U(9) }], boardBasisId: "",
    });
    expect(ids.packageTypes).toEqual([U(1)]);
    expect(ids.roomTypes).toEqual([]);
    expect(ids.airports).toEqual([U(5), U(6), U(9)]);
    expect(ids.boardBasis).toEqual([]);
  });
});

describe("addNights", () => {
  it("adds nights across a month end and rejects bad input", () => {
    expect(addNights("2027-06-28", 7)).toBe("2027-07-05");
    expect(addNights(null, 7)).toBeNull();
    expect(addNights("2027-06-28", 0)).toBeNull();
  });
});

describe("buildPostDetails", () => {
  it("a scraped deal shows only its plain columns", () => {
    const d = buildPostDetails(post(), emptyDetailNames());
    expect(d).toEqual({
      id: "c1", packageType: null, tourOperator: "Jet2 Holidays", travelDate: "2027-06-01", returnDate: "2027-06-08", nights: 7, travellers: null,
      transferType: null, flightMeals: null, flights: null, cruise: null, lodge: null,
      stay: { hotelName: "Hotel Sol", starRating: null, resort: null, destination: "Majorca", country: "Spain", boardBasis: "All Inclusive", roomType: null, checkInDate: null, checkInTime: null },
    });
  });

  it("a saved form resolves ids to names, with flights, travellers and transfer", () => {
    const d = buildPostDetails(
      post({
        form_values: {
          packageType: U(1), tourOperatorId: U(2), accommodationId: U(7), boardBasisId: U(3), roomType: U(4), passengersAdults: 2, passengersChildren: 1, passengersInfants: 0,
          transferType: "Private", flightMeals: "Yes", commission: 120, discount: 50,
          outboundDepartAirportId: U(5), outboundArriveAirportId: U(6), outboundDepartDate: "2027-06-01", outboundDepartTime: "06:30:00", outboundFlightNumber: "LS123",
          inboundDepartAirportId: U(6), inboundArriveAirportId: U(5), inboundDepartDate: "2027-06-08", inboundDepartTime: "12:00",
          inboundConnectingLegs: [{ departAirportId: U(5), arriveAirportId: U(6), departDate: "", departTime: "", arriveDate: "", arriveTime: "", flightNumber: "XX1" }],
        },
      }),
      names(),
    );
    expect(d.packageType).toBe("Package Holiday");
    expect(d.tourOperator).toBe("TUI");
    expect(d.travellers).toEqual({ adults: 2, children: 1, infants: 0 });
    expect(d.transferType).toBe("Private");
    expect(d.flightMeals).toBe(true);
    expect(d.stay).toMatchObject({ hotelName: "Grand Hotel", starRating: 4, resort: "Alcudia", destination: "Majorca", country: "Spain", boardBasis: "Half Board", roomType: "Sea view double" });
    expect(d.flights?.outbound).toEqual([
      { from: { code: "MAN", name: "Manchester" }, to: { code: "PMI", name: "Palma" }, departDate: "2027-06-01", departTime: "06:30", arriveDate: null, arriveTime: null, flightNumber: "LS123" },
    ]);
    expect(d.flights?.inbound).toHaveLength(2);
    expect(JSON.stringify(d)).not.toMatch(/commission|discount/i);
  });

  it("leaves out empty sections: no flights, no stay, 'None' transfer", () => {
    const d = buildPostDetails(
      post({ hotel_name: null, destination: null, country: null, board_basis: null, form_values: { packageType: U(1), transferType: "None" } }),
      names(),
    );
    expect(d.flights).toBeNull();
    expect(d.stay).toBeNull();
    expect(d.transferType).toBeNull();
    expect(d.flightMeals).toBeNull();
  });

  it("a cruise shows its cruise block and itinerary, no hotel; a cruise-only deal has no flights", () => {
    const n = names();
    n.packageTypes.set(U(10), "Cruise Package");
    const d = buildPostDetails(
      post({
        form_values: {
          packageType: U(10), cruiseOnly: true, cruiseTitle: "Med Gems", cruiseLine: "MSC", shipName: "Seaside", cruiseDate: "2027-06-01", cabinNumber: "9999",
          outboundDepartAirportId: U(5), cruiseItinerary: [{ day: 1, description: "Barcelona", subDescription: "" }, { day: 2, description: "" }],
        },
      }),
      n,
    );
    expect(d.stay).toBeNull();
    expect(d.flights).toBeNull();
    expect(d.cruise).toMatchObject({ line: "MSC", ship: "Seaside", cruiseOnly: true, itinerary: [{ day: 1, description: "Barcelona", subDescription: null }] });
    expect(JSON.stringify(d)).not.toContain("9999");
  });

  it("a hot tub break shows the lodge and park, never flights", () => {
    const n = names();
    n.packageTypes.set(U(11), "Hot Tub Break");
    n.parks.set(U(12), { name: "Woodland Park", location: "Devon" });
    n.lodges.set(U(13), { name: "Oak Lodge", sleeps: 6, bedrooms: 3, bathrooms: 2 });
    const d = buildPostDetails(post({ form_values: { packageType: U(11), parkId: U(12), lodgeId: U(13), pets: 1, outboundDepartAirportId: U(5) } }), n);
    expect(d.lodge).toEqual({ parkName: "Woodland Park", parkLocation: "Devon", lodgeName: "Oak Lodge", sleeps: 6, bedrooms: 3, bathrooms: 2, pets: 1 });
    expect(d.flights).toBeNull();
  });
});
