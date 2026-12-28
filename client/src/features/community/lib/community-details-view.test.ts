import { describe, it, expect } from "vitest";
import type { CommunityPostDetails } from "../types";
import { buildDetailsView, travellersText } from "./community-details-view";

const card = { price: "499.00", priceBasis: "pp" as const, pricePerPerson: "499.00", departureAirport: "Manchester", boardBasis: "All Inclusive", nights: 7, travelDate: "2027-06-01" };
const details = (over: Partial<CommunityPostDetails> = {}): CommunityPostDetails => ({
  id: "c1", packageType: null, tourOperator: null, travelDate: "2027-06-01", returnDate: "2027-06-08", nights: 7, travellers: null, transferType: null,
  flightMeals: null, stay: null, flights: null, cruise: null, lodge: null, ...over,
});
const leg = (over = {}) => ({ from: { code: "MAN", name: "Manchester" }, to: { code: "PMI", name: "Palma" }, departDate: "2027-06-01", departTime: "06:30", arriveDate: "2027-06-01", arriveTime: "10:05", flightNumber: "LS123", ...over });
const labels = (v: ReturnType<typeof buildDetailsView>) => v.facts.map((f) => f.key);

describe("buildDetailsView", () => {
  it("a scraped deal: plain-column rows, flying-from shown, no sections", () => {
    const v = buildDetailsView(card, details({ stay: { hotelName: "Hotel Sol", starRating: null, resort: null, destination: "Majorca", country: "Spain", boardBasis: "All Inclusive", roomType: null, checkInDate: null, checkInTime: null }, tourOperator: "Jet2" }));
    expect(labels(v)).toEqual(["hotel", "destination", "country", "board", "travel-date", "return-date", "nights", "operator", "flying-from"]);
    expect(v.flights).toBeNull();
    expect(v.cruise).toBeNull();
    expect(v.lodge).toBeNull();
    expect(v.price).toEqual({ perPerson: "£499", total: null });
  });

  it("drops rows with no value, with no placeholder text", () => {
    const v = buildDetailsView({ ...card, departureAirport: null, boardBasis: null, nights: null, travelDate: null }, details({ travelDate: null, returnDate: null, nights: null }));
    expect(v.facts).toEqual([]);
  });

  it("flights replace flying-from and become trip stops with airports and times", () => {
    const v = buildDetailsView(card, details({ flights: { outbound: [leg(), leg({ from: null, flightNumber: null, arriveDate: "2027-06-02" })], inbound: [leg({ departDate: "2027-06-08" })] } }));
    expect(labels(v)).not.toContain("flying-from");
    expect(v.flights?.outbound).toHaveLength(2);
    expect(v.flights?.outbound[0]).toMatchObject({ label: "Outbound flight", from: "MAN · Manchester", to: "PMI · Palma", departTime: "06:30", arriveTime: "10:05", lines: ["1 Jun 2027 · 06:30", "Flight LS123"] });
    expect(v.flights?.outbound[1]).toMatchObject({ label: "Outbound connection", from: "Airport TBC", landsNextDay: true });
    expect(v.flights?.inbound[0]).toMatchObject({ label: "Return flight", tone: "return" });
  });

  it("total price shows only when the price is a total", () => {
    expect(buildDetailsView({ ...card, priceBasis: "total", price: "998.00", pricePerPerson: "499.00" }, details()).price).toEqual({ perPerson: "£499", total: "£998" });
    expect(buildDetailsView({ ...card, price: null, pricePerPerson: null }, details()).price).toBeNull();
  });

  it("cruise and lodge sections appear only with rows", () => {
    const cruise = { title: null, line: "MSC", ship: "Seaside", sailingDate: "2027-06-01", cabinType: null, embarkation: null, debarkation: null, extras: null, cruiseOnly: false, preStayNights: 2, postStayNights: 0, itinerary: [{ day: 1, description: "Barcelona", subDescription: "Spain" }] };
    const v = buildDetailsView(card, details({ cruise }));
    expect(v.cruise?.facts.map((f) => f.key)).toEqual(["cruise-line", "cruise-ship", "cruise-date", "cruise-pre"]);
    expect(v.cruise?.itinerary).toEqual([{ day: 1, text: "Barcelona · Spain" }]);
    expect(buildDetailsView(card, details({ lodge: { parkName: null, parkLocation: null, lodgeName: null, sleeps: null, bedrooms: null, bathrooms: null, pets: 0 } })).lodge).toBeNull();
    expect(buildDetailsView(card, details({ lodge: { parkName: "Woodland", parkLocation: null, lodgeName: "Oak", sleeps: 6, bedrooms: 3, bathrooms: null, pets: 2 } })).lodge?.facts.map((f) => f.value)).toEqual(["Woodland", "Oak", "6", "3", "2 pets"]);
  });
});

describe("travellersText", () => {
  it("reads naturally", () => {
    expect(travellersText({ adults: 2, children: 1, infants: 0 })).toBe("2 adults, 1 child");
    expect(travellersText({ adults: 1, children: 2, infants: 1 })).toBe("1 adult, 2 children, 1 infant");
  });
});
