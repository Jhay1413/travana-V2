import { describe, it, expect } from "vitest";
import type { CommunityPost } from "@shared/schema";
import {
  assertCommunityPostUsable,
  buildQuoteFromFormValues,
  commissionFromRate,
  buildQuoteFromIngest,
  cruiseStayRows,
  ingestMapperInput,
  mergeSavedFormValues,
  pricesForTwoAdults,
  type CommunityMappedIds,
} from "./community-post.quote-mapper";

function post(over: Partial<CommunityPost> = {}): CommunityPost {
  return {
    id: "cp1", source: "ai-scraper", external_id: "x1", title: "Costa Escape", subtitle: null, destination: "Majorca", country: "Spain",
    hotel_name: "Hotel Sol", tour_operator: "Jet2 Holidays", departure_airport: "Manchester", board_basis: "All Inclusive", nights: 7,
    travel_date: "2027-06-01", price: "499.00", price_basis: "pp", currency: "GBP", deal_url: "https://deal", hashtags: [], images: [],
    status: "active", content_updated_at: new Date(), source_updated_at: null, raw_payload: null, created_at: new Date(), updated_at: new Date(),
    form_values: null, created_by: null, withdrawn_at: null, source_image_urls: [],
    ...over,
  } as CommunityPost;
}

function ids(over: Partial<CommunityMappedIds> = {}): CommunityMappedIds {
  return {
    countryId: "co1", destinationId: "de1", resortId: "re1", accommodationId: "ac1", boardBasisId: "bb1", tourOperatorId: "to1",
    outboundDepartAirportId: "ap1", warnings: [],
    ...over,
  } as CommunityMappedIds;
}

describe("assertCommunityPostUsable", () => {
  it("returns the travel date", () => {
    expect(assertCommunityPostUsable(post())).toBe("2027-06-01");
  });
  it("is a 422 with no travel date or a non-GBP price", () => {
    expect(() => assertCommunityPostUsable(post({ travel_date: null }))).toThrowError(expect.objectContaining({ statusCode: 422 }));
    expect(() => assertCommunityPostUsable(post({ currency: "EUR" }))).toThrowError(expect.objectContaining({ statusCode: 422 }));
    expect(() => assertCommunityPostUsable(post({ currency: "gbp" }))).not.toThrow();
  });
});

describe("pricesForTwoAdults", () => {
  it("per person: sales = pp x 2", () => {
    expect(pricesForTwoAdults("499.00", "pp")).toEqual({ sales: "998.00", perPerson: "499.00" });
  });
  it("total: pp = total / 2", () => {
    expect(pricesForTwoAdults("1000.00", "total")).toEqual({ sales: "1000.00", perPerson: "500.00" });
  });
  it("an unknown basis counts as per person, and no price is null", () => {
    expect(pricesForTwoAdults("100", null)).toEqual({ sales: "200.00", perPerson: "100.00" });
    expect(pricesForTwoAdults(null, "pp")).toBeNull();
  });
});

describe("ingestMapperInput", () => {
  it("gives the Import Deal mapper the plain text and an airport code only when it is one", () => {
    expect(ingestMapperInput(post())).toMatchObject({
      country: "Spain", destination: "Majorca", accommodation: "Hotel Sol", boardBasis: "All Inclusive", tourOperator: "Jet2 Holidays",
      outboundDepartAirportName: "Manchester", outboundDepartAirport: undefined, quoteTitle: "Costa Escape",
    });
    expect(ingestMapperInput(post({ departure_airport: "man" }))).toMatchObject({ outboundDepartAirportName: "man", outboundDepartAirport: "MAN" });
    expect(ingestMapperInput(post({ departure_airport: null }))).toMatchObject({ outboundDepartAirportName: undefined });
  });
});

describe("buildQuoteFromIngest", () => {
  it("maps a scraper deal to a Package Holiday for two adults with the deal link as the quote reference", () => {
    const { payload, warnings } = buildQuoteFromIngest(post(), ids(), "pt1", ["/img/1"], 10) as unknown as { payload: Record<string, unknown>; warnings: string[] };
    expect(payload).toMatchObject({
      holiday_type_id: "pt1", travel_date: "2027-06-01", quote_type: "manual", quote_status: "quoted", title: "Costa Escape", quote_ref: "https://deal",
      num_of_nights: 7, adult: 2, child: 0, infant: 0, sales_price: "998.00", price_per_person: "499.00", package_commission: "99.8",
      not_for_social: false, is_active: false, main_tour_operator_id: "to1", images: ["/img/1"],
    });
    // country / destination / resort are not quote columns, so they are not sent
    expect(payload).not.toHaveProperty("country");
    expect(payload.outboundFlight).toEqual({
      departing_airport_id: "ap1", arrival_airport_id: null, departure_date_time: new Date("2027-06-01T00:00:00"), arrival_date_time: null, flight_number: null,
    });
    expect(payload.primaryAccommodation).toMatchObject({ accomodation_id: "ac1", board_basis_id: "bb1", no_of_nights: 7 });
    expect(payload).not.toHaveProperty("isFreeQuote");
    expect(warnings).toEqual([]);
  });

  it("leaves unresolved names blank (never an error) and passes the mapper's warnings on", () => {
    const { payload, warnings } = buildQuoteFromIngest(
      post(),
      ids({ tourOperatorId: "", accommodationId: "", outboundDepartAirportId: "", countryId: "", warnings: ["\"Jet2 Holidays\" isn't in your agency's tour operators."] }),
      "pt1",
      [],
      10,
    ) as unknown as { payload: Record<string, unknown>; warnings: string[] };
    expect(payload.main_tour_operator_id).toBeUndefined();
    expect(payload).not.toHaveProperty("outboundFlight");
    expect(payload).not.toHaveProperty("primaryAccommodation");
    expect(warnings).toEqual(["\"Jet2 Holidays\" isn't in your agency's tour operators."]);
  });

  it("warns, rather than guessing silently, when nights or the price are missing", () => {
    const { payload, warnings } = buildQuoteFromIngest(post({ nights: null, price: null }), ids(), "pt1", [], 10) as unknown as { payload: Record<string, unknown>; warnings: string[] };
    expect(payload).toMatchObject({ num_of_nights: 1, sales_price: "0.00", price_per_person: "0.00" });
    expect(warnings).toHaveLength(2);
  });

  it("refuses a deal with no travel date or a non-GBP price", () => {
    expect(() => buildQuoteFromIngest(post({ travel_date: null }), ids(), "pt1", [], null, null)).toThrowError(expect.objectContaining({ statusCode: 422 }));
    expect(() => buildQuoteFromIngest(post({ currency: "EUR" }), ids(), "pt1", [], null, null)).toThrowError(expect.objectContaining({ statusCode: 422 }));
  });
});

describe("mergeSavedFormValues", () => {
  it("fills missing keys with the empty form and keeps saved values of the right type", () => {
    const merged = mergeSavedFormValues({ packageType: "pt1", nights: "10", passengersAdults: 3, tags: "oops", transfers: [{ cost: 1 }], unknown: "x" });
    expect(merged).toMatchObject({ packageType: "pt1", nights: 10, passengersAdults: 3, tags: [], flightMeals: "No", outboundConnectingLegs: [] });
    expect(merged.transfers).toHaveLength(1);
    expect(merged).not.toHaveProperty("unknown");
  });
  it("falls back to empty for a value of the wrong type", () => {
    expect(mergeSavedFormValues({ nights: "many", quoteTitle: 5, cruiseOnly: "yes" })).toMatchObject({ nights: 7, quoteTitle: "", cruiseOnly: false });
  });
});

describe("commissionFromRate", () => {
  it("is price x % / 100 - discount + service charge, 2 d.p.; no rate is 0", () => {
    expect(commissionFromRate(998, 10)).toBe(99.8);
    expect(commissionFromRate(333.33, 12.5)).toBe(41.67);
    expect(commissionFromRate(1000, 10, 20, 5)).toBe(85);
    expect(commissionFromRate(998, null)).toBe(0);
  });
});

describe("commission on a copy", () => {
  it("scraper deal: 0 with no rate, price x % with one", () => {
    const none = buildQuoteFromIngest(post(), ids(), "pt1", [], null) as unknown as { payload: Record<string, unknown> };
    expect(none.payload.package_commission).toBe("0");
    const rated = buildQuoteFromIngest(post(), ids(), "pt1", [], 12.5) as unknown as { payload: Record<string, unknown> };
    expect(rated.payload.package_commission).toBe("124.75");
  });
  it("saved form: the form's own commission (150) is ignored; rate, discount (20) and price (1500) decide it", () => {
    const formSaved = { packageType: "pt1", tourOperatorId: "to9", price: 1500, commission: 150, discount: 20, travelDate: "2027-01-01" };
    const holiday = { id: "pt1", name: "Package Holiday" };
    const rated = buildQuoteFromFormValues(post(), formSaved, holiday, [], "to9", 10) as unknown as { payload: Record<string, unknown> };
    expect(rated.payload.package_commission).toBe("130");
    const none = buildQuoteFromFormValues(post(), formSaved, holiday, [], "to9", null) as unknown as { payload: Record<string, unknown> };
    expect(none.payload.package_commission).toBe("0");
  });
});

describe("buildQuoteFromFormValues", () => {
  const holiday = { id: "pt1", name: "Package Holiday" };
  const saved = {
    packageType: "pt1", quoteTitle: "My deal", tourOperatorId: "to9", nights: 10, passengersAdults: 2, passengersChildren: 1, price: 1500,
    commission: 150, discount: 20, leadSource: "SHOP", tags: ["a"], transfers: [{ cost: 5, commission: 1 }], travelDate: "2027-01-01",
    outboundDepartAirportId: "ap5", outboundDepartDate: "2027-06-01", accommodationId: "ac5", status: "draft",
  };

  it("builds the payload with the quote form builder: own figures, commission from the agency rate (not the form's), no extras, tags or lead source", () => {
    const { payload } = buildQuoteFromFormValues(post(), saved, holiday, ["/img/1"], "to9", 10) as unknown as { payload: Record<string, unknown> };
    expect(payload).toMatchObject({
      holiday_type_id: "pt1", travel_date: "2027-06-01", title: "My deal", quote_ref: "https://deal", num_of_nights: 10, adult: 2, child: 1,
      sales_price: "1500", package_commission: "130", main_tour_operator_id: "to9", quote_status: "quoted", not_for_social: false, is_active: false, images: ["/img/1"],
    });
    for (const dropped of ["country", "destination", "resort", "lead_source", "tags"]) expect(payload).not.toHaveProperty(dropped);
    expect(payload.transfers).toEqual([]);
    expect(payload.carHires).toEqual([]);
    expect(payload).not.toHaveProperty("tags");
    expect(payload).not.toHaveProperty("lead_source");
    expect(payload.outboundFlight).toMatchObject({ departing_airport_id: "ap5" });
    expect(payload.primaryAccommodation).toMatchObject({ accomodation_id: "ac5" });
  });

  it("takes the operator the caller resolved, blank when none", () => {
    const { payload } = buildQuoteFromFormValues(post(), saved, holiday, [], null, null) as unknown as { payload: Record<string, unknown> };
    expect(payload.main_tour_operator_id).toBeUndefined();
  });

  it("drops ordinary extra hotels but keeps a cruise's pre and post stay rows", () => {
    const stay = (cruiseStay: "pre" | "post" | undefined, accommodationId: string) => ({ accommodationId, boardBasisId: "", roomType: "", checkInDate: "2027-06-11", checkInTime: "", noOfNights: 1, bookingRef: "", tourOperatorId: "", cost: 0, commission: 0, isIncludedInPackage: true, ...(cruiseStay ? { cruiseStay } : {}) });
    const cruise = { ...saved, packageType: "pt3", extraAccommodations: [stay(undefined, "extra"), stay("pre", "h-pre"), stay("post", "h-post"), null] };
    const { payload } = buildQuoteFromFormValues(post(), cruise, { id: "pt3", name: "Cruise Package" }, [], "to9", 10) as unknown as { payload: { extraAccommodations: { accomodation_id?: string; accommodation_id?: string }[] } };
    expect(JSON.stringify(payload.extraAccommodations)).toContain("h-pre");
    expect(JSON.stringify(payload.extraAccommodations)).toContain("h-post");
    expect(JSON.stringify(payload.extraAccommodations)).not.toContain("extra");
    expect(payload.extraAccommodations).toHaveLength(2);
  });

  it("drops every extra hotel of a deal finder post (no cruise stay rows)", () => {
    const row = { accommodationId: "extra", noOfNights: 2 };
    const { payload } = buildQuoteFromFormValues(post(), { ...saved, extraAccommodations: [row] }, holiday, [], "to9", 10) as unknown as { payload: { extraAccommodations: unknown[] } };
    expect(payload.extraAccommodations).toEqual([]);
    expect(cruiseStayRows([])).toEqual([]);
  });

  it("keeps the form's own holiday type shape (a Hot Tub Break has no flights or hotel row)", () => {
    const { payload } = buildQuoteFromFormValues(post(), { ...saved, packageType: "pt2", lodgeId: "l1" }, { id: "pt2", name: "Hot Tub Break" }, [], "to9", 10) as unknown as { payload: Record<string, unknown> };
    expect(payload).toMatchObject({ holiday_type_id: "pt2", lodge_id: "l1" });
    expect(payload).not.toHaveProperty("outboundFlight");
    expect(payload).not.toHaveProperty("primaryAccommodation");
  });

  it("is a 422 for no travel date or a non-GBP price", () => {
    expect(() => buildQuoteFromFormValues(post({ travel_date: null }), saved, holiday, [], null, null)).toThrowError(expect.objectContaining({ statusCode: 422 }));
    expect(() => buildQuoteFromFormValues(post({ currency: "USD" }), saved, holiday, [], null, null)).toThrowError(expect.objectContaining({ statusCode: 422 }));
  });
});
