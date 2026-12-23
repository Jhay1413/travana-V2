import { describe, it, expect } from "vitest";
import { AKOYA_DEAL } from "./community-post-import.fixtures";
import { CRUISE_DEAL, HOT_TUB_DEAL } from "./community-post-import.kind-fixtures";
import {
  buildExternalId, buildFormValues, buildHook, holidayTypeName, formTransferType, importPhotos, parseAirport, pricePerPerson, toMapperInput, toPostInput,
} from "./community-post-import.mapper";
import { parseImportDeal } from "./community-post-import.validator";
import type { ImportDeal } from "./community-post-import.types";

function load(over: Record<string, unknown> = {}): ImportDeal {
  const parsed = parseImportDeal({ ...AKOYA_DEAL, ...over });
  if (!parsed.ok) throw new Error(parsed.error);
  return parsed.deal;
}
const IDS = {
  countryId: "co1", destinationId: "de1", resortId: "re1", accommodationId: "ac1", boardBasisId: "bb1", tourOperatorId: "",
  outboundDepartAirportId: "ncl", outboundArriveAirportId: "rho", inboundDepartAirportId: "rho2", inboundArriveAirportId: "ncl2",
  warnings: [],
} as unknown as Parameters<typeof buildFormValues>[1];

describe("parseAirport", () => {
  it("splits 'Name (CODE)'", () => {
    expect(parseAirport("Rhodes, Diagoras (RHO)")).toEqual({ code: "RHO", name: "Rhodes, Diagoras" });
    expect(parseAirport("Newcastle (ncl)")).toEqual({ code: "NCL", name: "Newcastle" });
  });
  it("handles a bare code, a bare name and nothing", () => {
    expect(parseAirport("LGW")).toEqual({ code: "LGW", name: null });
    expect(parseAirport("Gatwick")).toEqual({ code: null, name: "Gatwick" });
    expect(parseAirport(null)).toEqual({ code: null, name: null });
  });
});

describe("buildExternalId", () => {
  it("derives supplier:hotel code:departure date:departure airport:nights", () => {
    expect(buildExternalId(load())).toBe("easyjet-holidays:grrh0136:2028-09-23:ncl:7n");
  });
  it("uses the hotel name when there is no code, and a placeholder when there is no flight", () => {
    const deal = load({ hotel: { name: "Hotel Sol & Mar", adults_only: false }, flights: null });
    expect(buildExternalId(deal)).toBe("easyjet-holidays:hotel-sol-mar:2028-09-23:none:7n");
  });
  it("keeps two stays of the same hotel, date and airport apart by their nights", () => {
    const trip = (nights: number) => ({ departure_date: "2028-09-23", nights });
    expect(buildExternalId(load({ trip: trip(7) }))).not.toBe(buildExternalId(load({ trip: trip(11) })));
    expect(buildExternalId(load({ trip: trip(11) }))).toBe("easyjet-holidays:grrh0136:2028-09-23:ncl:11n");
  });
  it("only uses characters the ingest id allows", () => {
    expect(buildExternalId(load({ source: { supplier: "Ünï Tour/Op!!" } }))).toMatch(/^[A-Za-z0-9._:~-]+$/);
  });
});

describe("toPostInput", () => {
  it("maps the sample deal onto the post columns with the holiday price as a total", () => {
    const post = toPostInput(load());
    expect(post).toMatchObject({
      title: "Akoya Sanctuary Suites", hotelName: "Akoya Sanctuary Suites", subtitle: "A boho four-star hideaway in Faliraki",
      country: "Greece", destination: "Rhodes", tourOperator: "easyJet holidays", departureAirport: "Newcastle (NCL)",
      boardBasis: "Bed and Breakfast", nights: 7, travelDate: "2028-09-23", price: "1828.00", priceBasis: "total", currency: "GBP",
      whoFor: "Adults only", holidayType: "Package Holiday", sourceUpdatedAt: null,
    });
    expect(post.dealUrl).toMatch(/^https:\/\/www\.easyjet\.com\//);
  });

  it("uses the tagline as the hook when it fits 40 characters, else no hook", () => {
    expect(toPostInput(load()).hook).toBe("A boho four-star hideaway in Faliraki");
    expect(toPostInput(load({ hotel: { name: "H", tagline: "A boho four-star hideaway in Faliraki, Rhodes" } })).hook).toBeNull();
  });

  it("joins the highlights as the caption when they fit 500 characters, else leaves it empty", () => {
    expect(toPostInput(load()).caption).toBe(
      "Brand-new boutique-style hotel with just 41 rooms and suites · Enjoy the pool bar and suites with private plunge pools and terraces · Just for adults",
    );
    expect(toPostInput(load({ highlights: ["x".repeat(501)] })).caption).toBeNull();
  });

  it("drops a link that is not https", () => {
    expect(toPostInput(load({ source: { supplier: "S", capture_url: "http://x.test/a" } })).dealUrl).toBeNull();
  });

  it("is Hotel Only without flights, and not adults only when the hotel is not", () => {
    const post = toPostInput(load({ flights: null, hotel: { name: "H", adults_only: false } }));
    expect(post).toMatchObject({ holidayType: "Hotel Only", whoFor: null });
  });

  it("keeps the first 10 photos, hotel photos first then room photos", () => {
    const deal = load();
    const photos = importPhotos(deal);
    expect(photos).toHaveLength(10);
    expect(photos.slice(0, 8)).toEqual((AKOYA_DEAL.images as { hotel_photos: string[] }).hotel_photos);
    expect(photos.slice(8)).toEqual((AKOYA_DEAL.images as { room_photos: string[] }).room_photos.slice(0, 2));
    expect(toPostInput(deal).images).toEqual(photos);
  });

  it("imports a non-GBP deal with its currency", () => {
    expect(toPostInput(load({ price: { currency: "eur", total: 900 } })).currency).toBe("EUR");
  });
});

describe("buildHook", () => {
  const hotel = (tagline: string | null) => ({ name: "H", tagline });
  it("uses notes when they fit 40 characters", () => {
    expect(buildHook(load({ notes: "Great Deal 26% off, SALE £100" }))).toBe("Great Deal 26% off, SALE £100");
  });
  it("uses the longest leading run of comma-separated parts that fits", () => {
    expect(buildHook(load({ notes: "Great Deal 26% off, SALE £100, Free kids places this summer" }))).toBe("Great Deal 26% off, SALE £100");
  });
  it("falls back to the tagline when the first part of the notes is too long or there are no notes", () => {
    expect(buildHook(load({ notes: "x".repeat(45), hotel: hotel("Short tagline") }))).toBe("Short tagline");
    expect(buildHook(load({ notes: null }))).toBe("A boho four-star hideaway in Faliraki");
  });
  it("prefers notes over the tagline, which still becomes the subtitle", () => {
    const post = toPostInput(load({ notes: "SALE £100" }));
    expect(post.hook).toBe("SALE £100");
    expect(post.subtitle).toBe("A boho four-star hideaway in Faliraki");
  });
  it("is empty when nothing fits", () => {
    expect(buildHook(load({ notes: "x".repeat(45), hotel: hotel(null) }))).toBeNull();
  });
});

describe("holidayTypeName", () => {
  it("uses deal_type when given (case-insensitive), else guesses from the outbound flight", () => {
    expect(holidayTypeName(load({ deal_type: " hotel only " }))).toBe("Hotel Only");
    expect(holidayTypeName(load({ deal_type: "Package Holiday", flights: null }))).toBe("Package Holiday");
    expect(holidayTypeName(load())).toBe("Package Holiday");
    expect(holidayTypeName(load({ flights: null }))).toBe("Hotel Only");
  });
  it("stores the deal_type on the post and leaves flights out of a Hotel Only deal", () => {
    const deal = load({ deal_type: "Hotel Only" });
    expect(toPostInput(deal).holidayType).toBe("Hotel Only");
    expect(buildFormValues(deal, IDS, "pt2", null)).not.toHaveProperty("outboundDepartAirportId");
  });
});

describe("toMapperInput", () => {
  it("passes the names and the airport codes parsed from 'Name (CODE)'", () => {
    expect(toMapperInput(load())).toMatchObject({
      country: "Greece", destination: "Rhodes", resort: "Faliraki", accommodation: "Akoya Sanctuary Suites", boardBasis: "Bed and Breakfast",
      outboundDepartAirport: "NCL", outboundDepartAirportName: "Newcastle", outboundArriveAirport: "RHO", outboundArriveAirportName: "Rhodes, Diagoras",
      inboundDepartAirport: "RHO", inboundArriveAirport: "NCL",
    });
  });
  it("never passes a tour operator (nothing is created or linked)", () => {
    expect(toMapperInput(load())).not.toHaveProperty("tourOperator");
  });
});

describe("formTransferType", () => {
  it("maps to the form's allowed values", () => {
    expect(formTransferType("Shared transfer")).toBe("Shared Transfer");
    expect(formTransferType("Private transfer")).toBe("Private Transfer");
    expect(formTransferType("Coach")).toBe("None");
    expect(formTransferType(null)).toBe("None");
  });
});

describe("buildFormValues", () => {
  it("fills the full quote form from the sample deal: price 1828 total / 914 pp, both flights, room, board, transfer", () => {
    const values = buildFormValues(load(), IDS, "pt1", "https://www.easyjet.com/x");
    expect(values).toMatchObject({
      packageType: "pt1", quoteTitle: "Akoya Sanctuary Suites", quoteLink: "https://www.easyjet.com/x", tourOperatorId: "",
      travelDate: "2028-09-23", nights: 7, passengersAdults: 2, passengersChildren: 0, transferType: "Shared Transfer",
      country: "co1", destination: "de1", resort: "re1", accommodationId: "ac1", boardBasisId: "bb1", checkInDate: "2028-09-23",
      roomType: "Bohemian Double Room", starRating: "4",
      outboundDepartAirportId: "ncl", outboundArriveAirportId: "rho", outboundDepartDate: "2028-09-23", outboundDepartTime: "07:30",
      outboundArriveDate: "2028-09-23", outboundArriveTime: "13:45", outboundFlightNumber: "EZY5633",
      inboundDepartAirportId: "rho2", inboundArriveAirportId: "ncl2", inboundDepartDate: "2028-09-30", inboundDepartTime: "14:25",
      inboundArriveDate: "2028-09-30", inboundArriveTime: "17:10", inboundFlightNumber: "EZY5634",
      price: 1828, pricePerPerson: 914, commission: 0, discount: 0, serviceCharge: 0,
    });
  });

  it("keeps the description, promo and deposit out of the form", () => {
    const json = JSON.stringify(buildFormValues(load(), IDS, "pt1", null));
    expect(json).not.toContain("plunge");
    expect(json).not.toContain("BOS2027");
  });

  it("leaves the inbound flight empty when the deal has none", () => {
    const deal = load({ flights: { outbound: (AKOYA_DEAL.flights as { outbound: unknown }).outbound } });
    expect(buildFormValues(deal, IDS, "pt1", null)).toMatchObject({ inboundFlightNumber: "", inboundDepartTime: "", inboundDepartDate: "", outboundFlightNumber: "EZY5633" });
  });

  it("moves the arrival to the next day for an overnight flight", () => {
    const deal = load({ flights: { outbound: { flight_number: "N1", date: "2028-09-23", from: "A (AAA)", to: "B (BBB)", departs: "23:00", arrives: "02:30" } } });
    expect(buildFormValues(deal, IDS, "pt1", null)).toMatchObject({ outboundArriveDate: "2028-09-24" });
  });

  it("divides the holiday price by the adults for the per-person price", () => {
    expect(pricePerPerson(load({ trip: { departure_date: "2028-09-23", nights: 7, adults: 3 }, price: { total: 1000 } }))).toBe(333.33);
  });

  it("leaves flights out of a Hotel Only deal", () => {
    expect(buildFormValues(load({ flights: null }), IDS, "pt2", null)).not.toHaveProperty("outboundDepartAirportId");
  });
});

describe("cruise and hot tub deals", () => {
  const loadKind = (raw: Record<string, unknown>): ImportDeal => {
    const parsed = parseImportDeal(raw);
    if (!parsed.ok) throw new Error(parsed.error);
    return parsed.deal;
  };

  it("builds the external id from supplier, ship, date and nights (airport last when there are flights)", () => {
    expect(buildExternalId(loadKind(CRUISE_DEAL))).toBe("cruise-holidays-direct:sample-serenade:2027-06-12:7n:man");
    expect(buildExternalId(loadKind({ ...CRUISE_DEAL, flights: undefined }))).toBe("cruise-holidays-direct:sample-serenade:2027-06-12:7n");
  });
  it("builds a lodge id from the lodge code, or the lodge name slug", () => {
    expect(buildExternalId(loadKind(HOT_TUB_DEAL))).toBe("hoseasons:lp27928:2027-03-05:3n");
    expect(buildExternalId(loadKind({ ...HOT_TUB_DEAL, lodge: { park_name: "P", lodge_name: "Lumiere VIP" } }))).toBe("hoseasons:lumiere-vip:2027-03-05:3n");
  });
  it("posts a cruise under its title with the ship as hotel name, and a lodge as '<lodge>, <park>' with the lodge as hotel", () => {
    expect(toPostInput(loadKind(CRUISE_DEAL))).toMatchObject({ title: "Western Med Escape", hotelName: "Sample Serenade", holidayType: "Cruise Package" });
    expect(toPostInput(loadKind(HOT_TUB_DEAL))).toMatchObject({ title: "Lumiere VIP, Snainton Lodges", hotelName: "Lumiere VIP", holidayType: "Hot Tub Break", country: "United Kingdom" });
  });
  it("does not hand the mapper a hotel for a cruise or a lodge", () => {
    expect(toMapperInput(loadKind(CRUISE_DEAL))).not.toHaveProperty("accommodation");
    expect(toMapperInput(loadKind(HOT_TUB_DEAL))).not.toHaveProperty("accommodation");
    expect(toMapperInput(load())).toHaveProperty("accommodation", "Akoya Sanctuary Suites");
    expect(toMapperInput(load())).not.toHaveProperty("extraAccommodations");
  });
  it("puts the post-cruise stay row on the day the cruise ends", () => {
    const form = buildFormValues(loadKind(CRUISE_DEAL), IDS, "pt", null, { cruise: { cruiseLine: "L", shipName: "S", hotels: [{ stay: "post", nights: 2, accommodationId: "h2" }] } });
    expect(form.postCruiseStay).toBe(2);
    expect(form.preCruiseStay).toBe(0);
    expect(form.extraAccommodations).toEqual([expect.objectContaining({ cruiseStay: "post", checkInDate: "2027-06-19", noOfNights: 2 })]);
  });
  it("leaves a plain hotel deal's form without cruise or lodge fields", () => {
    const form = buildFormValues(load(), IDS, "pt", null);
    for (const key of ["cruiseLine", "parkId", "lodgeId", "pets", "extraAccommodations"]) expect(form).not.toHaveProperty(key);
    expect(form.accommodationId).toBe("ac1");
  });
});
