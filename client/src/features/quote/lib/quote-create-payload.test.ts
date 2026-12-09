import { describe, expect, it } from "vitest";
import { defaultQuoteFormValues, type QuoteFormValues } from "@/features/quote/types/quote-form.types";
import { buildQuotePayload } from "./quote-create-payload";

const types = [
  { id: "pt-hot", name: "Hot Tub Break" },
  { id: "pt-cruise", name: "Cruise Package" },
  { id: "pt-pkg", name: "Package Holiday" },
  { id: "pt-hotel", name: "Hotel Only" },
  { id: "pt-flight", name: "Flight Only" },
];

const fixture = (over: Partial<QuoteFormValues> = {}): QuoteFormValues => ({
  ...defaultQuoteFormValues,
  packageType: "pt-pkg",
  travelDate: "2026-07-01",
  nights: 7,
  transferType: "Private Transfer",
  country: "c1",
  destination: "d1",
  accommodationId: "acc1",
  outboundDepartAirportId: "a1",
  outboundArriveAirportId: "a2",
  outboundDepartDate: "2026-07-01",
  inboundDepartAirportId: "a2",
  inboundArriveAirportId: "a1",
  inboundDepartDate: "2026-07-08",
  ...over,
});

// Loose view of the payload keys; the builder returns a wide type.
const asRecord = (p: object) => p as Record<string, unknown>;

describe("buildQuotePayload", () => {
  it("Package Holiday keeps flights, hotel and transfer type", () => {
    const p = asRecord(buildQuotePayload(fixture(), types));
    expect(p.outboundFlight).toBeDefined();
    expect(p.inboundFlight).toBeDefined();
    expect(p.primaryAccommodation).toBeDefined();
    expect(p.transfer_type).toBe("Private Transfer");
    expect(p.num_of_nights).toBe(7);
    expect(asRecord(p.primaryAccommodation)).not.toHaveProperty("star_rating");
  });

  it("Hotel Only leaves flights and transfer type out and sends the star rating", () => {
    const p = asRecord(buildQuotePayload(fixture({ packageType: "pt-hotel", starRating: "5" }), types));
    for (const key of ["outboundFlight", "inboundFlight", "outboundConnectingLegs", "inboundConnectingLegs", "transfer_type", "pre_booked_seats"]) {
      expect(p).not.toHaveProperty(key);
    }
    expect(p.flight_meals).toBe(false);
    expect(asRecord(p.primaryAccommodation).star_rating).toBe(5);
  });

  it("Hotel Only with a Flight extra sends the flights", () => {
    const p = asRecord(buildQuotePayload(fixture({ packageType: "pt-hotel", flightExtra: true }), types));
    expect(p.outboundFlight).toBeDefined();
    expect(p.inboundFlight).toBeDefined();
    expect(p).not.toHaveProperty("transfer_type");
  });

  it("Hotel Only without a star rating leaves the key out", () => {
    const p = asRecord(buildQuotePayload(fixture({ packageType: "pt-hotel" }), types));
    expect(asRecord(p.primaryAccommodation)).not.toHaveProperty("star_rating");
  });

  it("Flight Only leaves the hotel out, keeps country and destination, derives nights", () => {
    const p = asRecord(buildQuotePayload(fixture({ packageType: "pt-flight" }), types));
    expect(p).not.toHaveProperty("primaryAccommodation");
    expect(p).not.toHaveProperty("transfer_type");
    expect(p.country).toBe("c1");
    expect(p.destination).toBe("d1");
    expect(p.num_of_nights).toBe(7);
    expect(p.inboundFlight).toBeDefined();
  });

  it("Flight Only one-way leaves the return out and saves 0 nights", () => {
    const p = asRecord(
      buildQuotePayload(fixture({ packageType: "pt-flight", inboundDepartAirportId: "", inboundArriveAirportId: "", inboundDepartDate: "" }), types),
    );
    expect(p.outboundFlight).toBeDefined();
    expect(p).not.toHaveProperty("inboundFlight");
    expect(p.num_of_nights).toBe(0);
  });

  it("Hot Tub Break has no flights or hotel", () => {
    const p = asRecord(buildQuotePayload(fixture({ packageType: "pt-hot", lodgeId: "l1" }), types));
    expect(p).not.toHaveProperty("outboundFlight");
    expect(p).not.toHaveProperty("primaryAccommodation");
    expect(p.lodge_id).toBe("l1");
    expect(p.transfer_type).toBe("Private Transfer");
  });

  it("Cruise Package keeps flights unless cruise only", () => {
    expect(asRecord(buildQuotePayload(fixture({ packageType: "pt-cruise", cruiseLine: "P&O" }), types)).outboundFlight).toBeDefined();
    const only = asRecord(buildQuotePayload(fixture({ packageType: "pt-cruise", cruiseOnly: true }), types));
    expect(only).not.toHaveProperty("outboundFlight");
    expect(only.cruiseOnly).toBe(true);
  });

  it("with the package types not loaded nothing is dropped", () => {
    const p = asRecord(buildQuotePayload(fixture({ packageType: "pt-flight" }), undefined));
    expect(p.primaryAccommodation).toBeDefined();
    expect(p.outboundFlight).toBeDefined();
    expect(p.transfer_type).toBe("Private Transfer");
  });
});
