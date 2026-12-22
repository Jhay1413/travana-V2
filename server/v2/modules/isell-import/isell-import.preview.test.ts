import { describe, expect, it } from "vitest";
import type { IsellOverview } from "@shared/isell-import/isell-overview.contract";
import { fixture } from "../isell-reader/isell-reader.fixtures";
import { parseOverview } from "../isell-reader/isell-reader.overview-parser";
import { buildPreviewForm, hotelResortText, stayOf } from "./isell-import.preview";
import type { ProposalSet } from "./isell-import.catalogue";
import type { ImportLookups } from "./isell-import.types";

const LOOKUPS: ImportLookups = {
  holidayTypes: [
    { id: "ht-package", name: "Package Holiday" },
    { id: "ht-hotel", name: "Hotel Only" },
    { id: "ht-flight", name: " Flight  Only " },
  ],
  operatorId: "op-1",
  accommodationId: "acc-1",
  boardBasisId: "board-1",
  airportIds: { LGW: "ap-lgw", PMI: "ap-pmi" },
};

const pkg = (): IsellOverview => parseOverview(fixture("overview-package.html"));
const rooms = (map: Record<string, { id: string } | { token: string }>): ProposalSet => ({ byKey: {}, pending: [], roomTypes: map });
const ROOMS = rooms({ "tst01 - test double room": { id: "room-1" }, "test double room": { id: "room-2" }, "test twin room": { id: "room-3" } });
const build = (overview: IsellOverview, lookups: ImportLookups = LOOKUPS, proposals: ProposalSet | null = ROOMS) => buildPreviewForm(overview, "HAY-1000001", lookups, null, proposals);

describe("buildPreviewForm: a clean package", () => {
  const out = build(pkg());

  it("has nothing unresolved and the payments note", () => {
    expect(out.unresolved).toEqual([]);
    expect(out.notes).toEqual(["Payments will be added from iSell after you save."]);
  });

  it("fills the form's own fields with the owner's money rules (Total Cost, Profit, no discount or service charge)", () => {
    expect(out.form).toMatchObject({
      haysRef: "HAY-1000001",
      supplierRef: "7770001",
      packageType: "ht-package",
      tourOperatorId: "op-1",
      travelDate: "2027-09-11",
      nights: 7,
      passengersAdults: 2,
      passengersChildren: 1,
      passengersInfants: 0,
      childAges: [11],
      accommodationId: "acc-1",
      boardBasisId: "board-1",
      roomType: "room-1",
      checkInDate: "2027-09-11",
      price: 2400,
      commission: 300,
      discount: 0,
      serviceCharge: 0,
    });
  });

  it("fills the outbound and inbound flights as dates, times and airport ids", () => {
    expect(out.form).toMatchObject({
      outboundDepartAirportId: "ap-lgw",
      outboundArriveAirportId: "ap-pmi",
      outboundDepartDate: "2027-09-11",
      outboundDepartTime: "06:50",
      outboundArriveDate: "2027-09-11",
      outboundArriveTime: "10:35",
      outboundFlightNumber: "1001",
      inboundDepartAirportId: "ap-pmi",
      inboundArriveAirportId: "ap-lgw",
      inboundFlightNumber: "1002",
    });
    expect(out.form.outboundConnectingLegs).toBeUndefined();
  });

  it("carries no passenger name, date of birth or contact detail", () => {
    const text = JSON.stringify(out);
    for (const forbidden of ["Customer", "Spouse", "Test Child", "1985", "07700", "example.test"]) expect(text).not.toContain(forbidden);
  });
});

describe("buildPreviewForm: what Travana could not match is left for staff to pick", () => {
  it("flags an unknown operator, hotel, board basis and airport, and leaves them out of the form", () => {
    const out = build(pkg(), { ...LOOKUPS, operatorId: null, accommodationId: null, boardBasisId: null, airportIds: { LGW: "ap-lgw", PMI: null } });
    expect(out.form.tourOperatorId).toBeUndefined();
    expect(out.form.accommodationId).toBeUndefined();
    expect(out.form.boardBasisId).toBeUndefined();
    const flagged = out.unresolved.map((u) => [u.field, u.problemCode]);
    expect(flagged).toEqual(
      expect.arrayContaining([
        ["tourOperatorId", "TOUR_OPERATOR_UNKNOWN"],
        ["accommodationId", "ACCOMMODATION_UNKNOWN"],
        ["boardBasisId", "BOARD_BASIS_UNKNOWN"],
        ["outboundArriveAirportId", "AIRPORT_UNKNOWN"],
        ["inboundDepartAirportId", "AIRPORT_UNKNOWN"],
      ]),
    );
    expect(out.unresolved.find((u) => u.field === "outboundArriveAirportId")).toMatchObject({ isellValue: "PMI", message: expect.stringContaining("airport") });
    expect(out.unresolved.find((u) => u.field === "accommodationId")?.isellValue).toEqual(expect.any(String));
  });

  it("flags a holiday type that is not in the catalogue", () => {
    const out = build(pkg(), { ...LOOKUPS, holidayTypes: [] });
    expect(out.form.packageType).toBeUndefined();
    expect(out.unresolved.map((u) => u.problemCode)).toContain("HOLIDAY_TYPE_UNKNOWN");
  });

  it("flags a missing supplier reference and missing money", () => {
    const o = pkg();
    const [first, ...rest] = o.elements;
    if (first.kind === "unknown") throw new Error("readable");
    const out = build({ ...o, elements: [{ ...first, operatorReference: null, supplierReference: null }, ...rest], financials: { ...o.financials, totalCost: null } });
    expect(out.form.supplierRef).toBeUndefined();
    expect(out.form.price).toBeUndefined();
    expect(out.form.commission).toBeUndefined();
    const codes = out.unresolved.map((u) => u.problemCode);
    expect(codes).toContain("SUPPLIER_REF_MISSING");
    expect(codes).toContain("MONEY_MISSING");
  });

  it("flags a child without a date of birth (age 0 placeholder) and a booking with no passengers", () => {
    const o = pkg();
    const noDob = build({ ...o, passengers: o.passengers.map((p) => (p.type === "child" ? { ...p, dateOfBirth: null } : p)) });
    expect(noDob.unresolved.map((u) => u.problemCode)).toContain("CHILD_AGE_MISSING");
    expect(noDob.form.childAges).toEqual([0]);
    const none = build({ ...o, passengers: [] });
    expect(none.unresolved.map((u) => u.problemCode)).toContain("PASSENGERS_MISSING");
    expect(none.form.passengersAdults).toBeUndefined();
  });

  it("flags parts it could not read, and parts the AI read, as 'elements'", () => {
    const o = pkg();
    const unread = build({ ...o, elements: [...o.elements, { kind: "unknown", text: "???" }] });
    expect(unread.unresolved).toContainEqual(expect.objectContaining({ field: "elements", problemCode: "ELEMENT_NOT_READ" }));
    const [first, ...rest] = o.elements;
    if (first.kind === "unknown") throw new Error("readable");
    const ai = build({ ...o, elements: [{ ...first, fromAi: true }, ...rest] });
    expect(ai.unresolved).toContainEqual(expect.objectContaining({ field: "elements", problemCode: "ELEMENT_FROM_AI" }));
  });
});

describe("buildPreviewForm: the hotel's place in the catalogue", () => {
  it("fills country, destination and resort when the chain is complete", () => {
    const out = buildPreviewForm(pkg(), "HAY-1000001", LOOKUPS, { countryId: "c-1", destinationId: "d-1", resortId: "r-1" });
    expect(out.form).toMatchObject({ country: "c-1", destination: "d-1", resort: "r-1", accommodationId: "acc-1" });
    expect(out.unresolved).toEqual([]);
  });
  it("fills what exists and leaves the rest out, with no warning, when the chain stops", () => {
    const out = buildPreviewForm(pkg(), "HAY-1000001", LOOKUPS, { countryId: null, destinationId: null, resortId: "r-1" });
    expect(out.form.resort).toBe("r-1");
    expect(out.form.destination).toBeUndefined();
    expect(out.form.country).toBeUndefined();
    expect(out.unresolved).toEqual([]);
  });
  it("adds nothing without a location", () => {
    const out = buildPreviewForm(pkg(), "HAY-1000001", LOOKUPS, null);
    expect(out.form.country).toBeUndefined();
  });
});

describe("hotelResortText", () => {
  it("is the resort iSell shows for the hotel, or null", () => {
    expect(typeof hotelResortText(pkg())).toBe("string");
    expect(hotelResortText({ ...pkg(), elements: [] })).toBeNull();
  });
});

describe("buildPreviewForm: other holiday shapes", () => {
  it("hotel only: no flights, the transfers become included Extras rows", () => {
    const out = build(parseOverview(fixture("overview-hotel-only.html")));
    expect(out.form.packageType).toBe("ht-hotel");
    expect(out.form.outboundFlightNumber).toBeUndefined();
    expect(out.form.transfers).toHaveLength(2);
    expect(out.form.transfers?.every((t) => t.isIncludedInPackage)).toBe(true);
  });

  it("flight only: no hotel fields, nights worked out from the flights", () => {
    const out = build(parseOverview(fixture("overview-flight-only.html")));
    expect(out.form.packageType).toBe("ht-flight");
    expect(out.form.accommodationId).toBeUndefined();
    expect(out.form.nights).toBeGreaterThan(0);
  });

  it("puts connecting legs after the first leg of each way", () => {
    const o = pkg();
    const [first, ...rest] = o.elements;
    if (first.kind === "unknown") throw new Error("readable");
    const f = (n: string, dep: string, arr: string, d: string, a: string) => ({ flightNumber: n, departureAirport: dep, departureDateTime: d, arrivalAirport: arr, arrivalDateTime: a });
    const flights = [f("1", "LGW", "AMS", "2027-09-11T06:00", "2027-09-11T08:00"), f("2", "AMS", "PMI", "2027-09-11T10:00", "2027-09-11T12:30"), f("3", "PMI", "LGW", "2027-09-18T12:00", "2027-09-18T14:00")];
    const out = build({ ...o, elements: [{ ...first, flights }, ...rest] });
    expect(out.form.outboundFlightNumber).toBe("1");
    expect(out.form.outboundConnectingLegs).toEqual([
      { departAirportId: "", departAirport: "", arriveAirportId: "ap-pmi", arriveAirport: "", departDate: "2027-09-11", departTime: "10:00", arriveDate: "2027-09-11", arriveTime: "12:30", flightNumber: "2" },
    ]);
    // AMS is not in the lookups: the connecting leg is flagged for the staff.
    expect(out.unresolved).toContainEqual(expect.objectContaining({ field: "outboundConnectingLegs", problemCode: "AIRPORT_UNKNOWN", isellValue: "AMS" }));
    expect(out.form.inboundFlightNumber).toBe("3");
  });
});

// ---- cruise and hot tub break

const CRUISE_LOOKUPS: ImportLookups = {
  holidayTypes: [...LOOKUPS.holidayTypes, { id: "ht-cruise", name: "Cruise Package" }, { id: "ht-hottub", name: "Hot Tub Break" }],
  operatorId: "op-cruise",
  accommodationId: null,
  boardBasisId: null,
  airportIds: {},
  cruiseLineName: "Test Cruise Line",
  cruiseShipName: "Test Voyager of the Seas",
  hotelMatches: [
    { accommodationId: "acc-pre", boardBasisId: "board-bb" },
    { accommodationId: "acc-post", boardBasisId: "board-bb" },
  ],
  hotelOperatorIds: ["op-hotels", "op-hotels"],
};
const cruise = (): IsellOverview => parseOverview(fixture("overview-cruise.html"));
const hotTub = (): IsellOverview => parseOverview(fixture("overview-hot-tub.html"));

describe("buildPreviewForm: a cruise", () => {
  const out = build(cruise(), CRUISE_LOOKUPS);

  it("is a Cruise Package, filled from the cruise element (Total Cost and Profit stay iSell's)", () => {
    expect(out.form).toMatchObject({
      packageType: "ht-cruise",
      tourOperatorId: "op-cruise",
      supplierRef: "5550010",
      cruiseTitle: "7 Night Test Islands Cruise",
      cruiseLine: "Test Cruise Line",
      shipName: "Test Voyager of the Seas",
      cruiseDate: "2027-05-11",
      cabinType: "Test Balcony Stateroom (grade 1B)",
      cabinNumber: "9999",
      embarkation: "Test Port",
      debarkation: "Test Port",
      cruiseOnly: true,
      nights: 7,
      price: 2400,
      commission: 300,
      discount: 0,
      serviceCharge: 0,
    });
    expect(out.form.cruiseItinerary).toHaveLength(8);
    expect(out.form.cruiseItinerary?.[1]).toEqual({ day: 2, description: "Cruising", subDescription: "" });
  });

  it("does not fill a primary hotel for a cruise (the hotels are Extras)", () => {
    expect(out.form.accommodationId).toBeUndefined();
    expect(out.form.boardBasisId).toBeUndefined();
    expect(out.unresolved).toEqual([]);
  });

  it("classifies the hotel that checks out by embarkation as PRE and the one that checks in at disembarkation as POST", () => {
    expect(out.form.preCruiseStay).toBe(2);
    expect(out.form.postCruiseStay).toBe(2);
    expect(out.form.extraAccommodations).toEqual([
      { bookingRef: "5550011", tourOperatorId: "op-hotels", accommodationId: "acc-pre", boardBasisId: "board-bb", roomType: "room-2", checkInDate: "2027-05-09", checkInTime: "15:00", noOfNights: 2, cost: 0, commission: 0, isIncludedInPackage: true, cruiseStay: "pre" },
      { bookingRef: "5550012", tourOperatorId: "op-hotels", accommodationId: "acc-post", boardBasisId: "board-bb", roomType: "room-3", checkInDate: "2027-05-18", checkInTime: "15:00", noOfNights: 2, cost: 0, commission: 0, isIncludedInPackage: true, cruiseStay: "post" },
    ]);
  });

  it("a hotel in the middle of the cruise is an ordinary extra (no cruise stay), listed before pre and post", () => {
    const o = cruise();
    const [pre, c, post] = o.elements;
    if (pre.kind === "unknown" || post.kind === "unknown") throw new Error("readable");
    const mid = { ...post, hotelName: "Hotel Test Middle", checkIn: "2027-05-14T15:00", checkOut: "2027-05-15T10:00", fromDate: "2027-05-14", nights: 1 };
    const res = build({ ...o, elements: [pre, c, mid] }, { ...CRUISE_LOOKUPS, hotelMatches: [CRUISE_LOOKUPS.hotelMatches![0], CRUISE_LOOKUPS.hotelMatches![1]] });
    expect(res.form.extraAccommodations?.map((r) => [r.cruiseStay ?? "extra", r.checkInDate])).toEqual([["extra", "2027-05-14"], ["pre", "2027-05-09"]]);
    expect(res.form.postCruiseStay).toBeUndefined();
  });

  it("flags an unknown cruise line, and unknown hotels or boards of the stays, for the staff", () => {
    const res = build(cruise(), { ...CRUISE_LOOKUPS, cruiseLineName: null, hotelMatches: [{ accommodationId: null, boardBasisId: null }, CRUISE_LOOKUPS.hotelMatches![1]] });
    expect(res.form.cruiseLine).toBeUndefined();
    const flagged = res.unresolved.map((u) => [u.field, u.problemCode]);
    expect(flagged).toEqual(expect.arrayContaining([["cruiseLine", "CRUISE_LINE_UNKNOWN"], ["extraAccommodations", "ACCOMMODATION_UNKNOWN"], ["extraAccommodations", "BOARD_BASIS_UNKNOWN"]]));
    expect(res.unresolved.find((u) => u.problemCode === "CRUISE_LINE_UNKNOWN")?.isellValue).toBe("Test Cruises");
  });

  it("resolves the cruise operator like any operator (it flags the pick-once message when unknown)", () => {
    const res = build(cruise(), { ...CRUISE_LOOKUPS, operatorId: null });
    expect(res.unresolved.find((u) => u.field === "tourOperatorId")?.message).toBe("Pick the operator once — Travana will remember it for next time.");
    expect(res.isellSupplier).toBe("Test Cruises Ltd");
  });

  it("carries no passenger name or date of birth", () => {
    const text = JSON.stringify(out);
    for (const forbidden of ["Test Customer", "Test Spouse", "1985", "1986"]) expect(text).not.toContain(forbidden);
  });
});

describe("buildPreviewForm: a hot tub break", () => {
  const LODGE_LOOKUPS: ImportLookups = { ...CRUISE_LOOKUPS, lodge: { state: "matched", lodgeId: "lodge-1", parkId: "park-1" }, hotelMatches: [{ accommodationId: "acc-x", boardBasisId: null }], hotelOperatorIds: [null], cruiseLineName: null, cruiseShipName: null };

  it("is a Hot Tub Break with the lodge and park, check-in, nights and party, and no hotel, board or flights", () => {
    const out = build(hotTub(), LODGE_LOOKUPS);
    expect(out.form).toMatchObject({ packageType: "ht-hottub", lodgeId: "lodge-1", parkId: "park-1", checkInDate: "2027-06-14", nights: 4, passengersAdults: 2, passengersChildren: 1, price: 2400, commission: 300 });
    expect(out.form.accommodationId).toBeUndefined();
    expect(out.form.boardBasisId).toBeUndefined();
    expect(out.form.outboundFlightNumber).toBeUndefined();
    expect(out.form.country).toBeUndefined();
    expect(out.unresolved.map((u) => u.problemCode)).not.toContain("ACCOMMODATION_UNKNOWN");
  });

  it("several lodges that fit: still a hot tub break, the lodge is left for the staff (LODGE_UNKNOWN with the hotel name)", () => {
    const out = build(hotTub(), { ...LODGE_LOOKUPS, lodge: { state: "ambiguous" } });
    expect(out.form.packageType).toBe("ht-hottub");
    expect(out.form.lodgeId).toBeUndefined();
    expect(out.unresolved).toContainEqual(expect.objectContaining({ field: "lodgeId", problemCode: "LODGE_UNKNOWN", isellValue: "Test Lodge Lumiere" }));
  });

  it("a lodge with no park still fills the lodge", () => {
    const out = build(hotTub(), { ...LODGE_LOOKUPS, lodge: { state: "matched", lodgeId: "lodge-1", parkId: null } });
    expect(out.form.lodgeId).toBe("lodge-1");
    expect(out.form.parkId).toBeUndefined();
  });

  it("no lodge but the operator mostly sells hot tub breaks: suggests the type (filled and flagged) and asks for the lodge", () => {
    const out = build(hotTub(), { ...LODGE_LOOKUPS, lodge: null, suggestHotTub: true });
    expect(out.form.packageType).toBe("ht-hottub");
    const flagged = out.unresolved.map((u) => [u.field, u.problemCode]);
    expect(flagged).toEqual(expect.arrayContaining([["packageType", "HOLIDAY_TYPE_SUGGESTED"], ["lodgeId", "LODGE_UNKNOWN"]]));
    expect(out.unresolved.find((u) => u.problemCode === "HOLIDAY_TYPE_SUGGESTED")?.message).toBe("Looks like a hot tub break — check the holiday type and pick the lodge.");
  });

  it("no lodge and no suggestion: an ordinary hotel only booking, as before", () => {
    const out = build(hotTub(), { ...LODGE_LOOKUPS, lodge: null, suggestHotTub: false });
    expect(out.form.packageType).toBe("ht-hotel");
    expect(out.form.lodgeId).toBeUndefined();
  });
});

describe("review fixes: suggestion keeps data, cruise nights, stay dates, unread cruise", () => {
  it("a suggestion only changes the holiday type: the hotel, flights, location and nights are still filled for the booking's real kind", () => {
    const out = buildPreviewForm(pkg(), "HAY-1000001", { ...CRUISE_LOOKUPS, accommodationId: "acc-1", boardBasisId: "board-1", airportIds: LOOKUPS.airportIds, suggestHotTub: true, lodge: null }, { countryId: "c-1", destinationId: "d-1", resortId: "r-1" });
    expect(out.form.packageType).toBe("ht-hottub");
    expect(out.form).toMatchObject({ accommodationId: "acc-1", boardBasisId: "board-1", outboundFlightNumber: "1001", inboundFlightNumber: "1002", nights: 7, country: "c-1", destination: "d-1", resort: "r-1" });
    expect(out.unresolved.map((u) => u.problemCode)).toEqual(expect.arrayContaining(["HOLIDAY_TYPE_SUGGESTED", "LODGE_UNKNOWN"]));
  });

  it("a flight only booking is never suggested as a hot tub break", () => {
    const out = buildPreviewForm(parseOverview(fixture("overview-flight-only.html")), "HAY-1000001", { ...LOOKUPS, suggestHotTub: true, lodge: null });
    expect(out.form.packageType).toBe("ht-flight");
    expect(out.unresolved.map((u) => u.problemCode)).not.toContain("HOLIDAY_TYPE_SUGGESTED");
  });

  it("a cruise's nights are its own: a title without a night count and unreadable dates leave nights empty, never a hotel's", () => {
    const o = cruise();
    const [pre, c, post] = o.elements;
    if (c.kind !== "cruise" || !c.cruise) throw new Error("cruise expected");
    const noNights = { ...c, nights: null, cruise: { ...c.cruise, nights: null } };
    const out = build({ ...o, elements: [pre, noNights, post] }, CRUISE_LOOKUPS);
    expect(out.form.nights).toBeUndefined();
  });

  it("a stay with no Checkout gets check-in + nights; one with no night count gets the days between the dates", () => {
    const o = cruise();
    const pre = o.elements[0];
    if (pre.kind === "unknown") throw new Error("readable");
    expect(stayOf({ ...pre, checkOut: null })).toEqual({ checkIn: "2027-05-09", checkOut: "2027-05-11", nights: 2 });
    expect(stayOf({ ...pre, nights: null })).toEqual({ checkIn: "2027-05-09", checkOut: "2027-05-11", nights: 2 });
    expect(stayOf({ ...pre, nights: null, checkOut: null }).nights).toBe(0);
  });

  it("a pre stay found only through the derived checkout is still the pre-cruise stay", () => {
    const o = cruise();
    const [pre, c, post] = o.elements;
    if (pre.kind === "unknown") throw new Error("readable");
    const out = build({ ...o, elements: [{ ...pre, checkOut: null }, c, post] }, CRUISE_LOOKUPS);
    expect(out.form.preCruiseStay).toBe(2);
    expect(out.form.extraAccommodations?.some((r) => r.cruiseStay === "pre")).toBe(true);
  });

  it("a stay of no nights is an ordinary extra row, not a managed pre or post stay", () => {
    const o = cruise();
    const [pre, c, post] = o.elements;
    if (pre.kind === "unknown") throw new Error("readable");
    const out = build({ ...o, elements: [{ ...pre, nights: null, checkOut: null }, c, post] }, CRUISE_LOOKUPS);
    expect(out.form.preCruiseStay).toBeUndefined();
    expect(out.form.extraAccommodations?.find((r) => r.bookingRef === "5550011")?.cruiseStay).toBeUndefined();
  });

  it("a cruise the parser could not read: the holiday type is flagged, not chosen, and no primary hotel is filled", () => {
    const o = cruise();
    const [pre, , post] = o.elements;
    const out = build({ ...o, elements: [pre, { kind: "unknown", text: "Excursion | X | Cruise | Test Cruises Ltd" }, post] }, CRUISE_LOOKUPS);
    expect(out.form.packageType).toBeUndefined();
    expect(out.unresolved.map((u) => u.problemCode)).toEqual(expect.arrayContaining(["HOLIDAY_TYPE_UNKNOWN", "ELEMENT_NOT_READ"]));
    expect(out.form.accommodationId).toBeUndefined();
  });
});

describe("pending catalogue: a hotel, resort or room type the catalogue does not have", () => {
  const PENDING_SET: ProposalSet = {
    byKey: { primary: { kind: "pending", hotelToken: "h1", resortId: null, resortToken: "r1", destinationId: "d-1", countryId: "c-1", byAi: true } },
    roomTypes: { "tst01 - test double room": { token: "t1" } },
    pending: [
      { token: "r1", kind: "resort", name: "Test Bay", destinationId: "d-1", countryId: "c-1" },
      { token: "h1", kind: "hotel", name: "Hotel Test Sol", destinationId: "d-1", countryId: "c-1", resortId: null, resortToken: "r1" },
      { token: "t1", kind: "roomType", name: "TST01 - Test Double Room" },
    ],
  };

  it("a package hotel that is not in the catalogue: the resort and hotel are pending ids, country and destination are the chosen real ids", () => {
    const out = build(pkg(), { ...LOOKUPS, accommodationId: null }, PENDING_SET);
    expect(out.form).toMatchObject({ accommodationId: "new:h1", resort: "new:r1", destination: "d-1", country: "c-1", roomType: "new:t1" });
    expect(out.pendingCatalogue).toEqual(PENDING_SET.pending);
    const flagged = out.unresolved.map((u) => [u.field, u.problemCode]);
    expect(flagged).toEqual(expect.arrayContaining([["accommodationId", "ACCOMMODATION_WILL_BE_ADDED"], ["roomType", "ACCOMMODATION_WILL_BE_ADDED"], ["destination", "LOCATION_CHOSEN_BY_AI"], ["country", "LOCATION_CHOSEN_BY_AI"]]));
    expect(flagged).not.toContainEqual(["accommodationId", "ACCOMMODATION_UNKNOWN"]);
    expect(out.unresolved.find((u) => u.problemCode === "ACCOMMODATION_WILL_BE_ADDED")?.message).toBe("New — added when you save.");
    expect(out.unresolved.find((u) => u.problemCode === "LOCATION_CHOSEN_BY_AI")?.message).toBe("Chosen by AI — check.");
  });

  it("an existing resort found without the AI is not flagged as chosen by AI", () => {
    const set: ProposalSet = { ...PENDING_SET, byKey: { primary: { kind: "pending", hotelToken: "h1", resortId: "r-9", resortToken: null, destinationId: "d-1", countryId: "c-1", byAi: false } } };
    const out = build(pkg(), { ...LOOKUPS, accommodationId: null }, set);
    expect(out.form.resort).toBe("r-9");
    expect(out.unresolved.map((u) => u.problemCode)).not.toContain("LOCATION_CHOSEN_BY_AI");
  });

  it("with no proposal the hotel stays unknown for the staff, as before", () => {
    const out = build(pkg(), { ...LOOKUPS, accommodationId: null }, rooms({}));
    expect(out.form.accommodationId).toBeUndefined();
    expect(out.pendingCatalogue).toEqual([]);
    expect(out.unresolved.map((u) => u.problemCode)).toContain("ACCOMMODATION_UNKNOWN");
  });

  it("a cruise stay row (EXTRA accommodation) carries the pending hotel and room type too", () => {
    const set: ProposalSet = {
      byKey: { "row:0": { kind: "pending", hotelToken: "h1", resortId: "r-9", resortToken: null, destinationId: "d-1", countryId: "c-1", byAi: false } },
      roomTypes: { "test double room": { token: "t1" }, "test twin room": { id: "room-3" } },
      pending: [{ token: "h1", kind: "hotel", name: "Hotel Test Puerto", destinationId: "d-1", countryId: "c-1", resortId: "r-9", resortToken: null }, { token: "t1", kind: "roomType", name: "Test Double Room" }],
    };
    const out = build(cruise(), { ...CRUISE_LOOKUPS, hotelMatches: [{ accommodationId: null, boardBasisId: "board-bb" }, CRUISE_LOOKUPS.hotelMatches![1]] }, set);
    const pre = out.form.extraAccommodations?.find((r) => r.cruiseStay === "pre");
    expect(pre).toMatchObject({ accommodationId: "new:h1", roomType: "new:t1", boardBasisId: "board-bb", cost: 0, commission: 0, isIncludedInPackage: true });
    expect(out.unresolved.map((u) => [u.field, u.problemCode])).toEqual(expect.arrayContaining([["extraAccommodations", "ACCOMMODATION_WILL_BE_ADDED"]]));
    expect(out.unresolved.map((u) => u.problemCode)).not.toContain("ACCOMMODATION_UNKNOWN");
  });
});

describe("extra accommodation rows: room type and operator", () => {
  it("a room type is the catalogue id, matched to iSell's text on the primary hotel and on each stay row", () => {
    const out = build(cruise(), CRUISE_LOOKUPS);
    expect(out.form.extraAccommodations?.map((r) => r.roomType)).toEqual(["room-2", "room-3"]);
    expect(build(pkg()).form.roomType).toBe("room-1");
  });

  it("a room type with no match and no proposal leaves the field empty rather than putting text in a list field", () => {
    expect(build(pkg(), LOOKUPS, rooms({})).form.roomType).toBeUndefined();
  });

  it("a row whose supplier is not resolved is flagged with the pick-once message, and its iSell supplier is kept for remembering", () => {
    const out = build(cruise(), { ...CRUISE_LOOKUPS, hotelOperatorIds: [null, "op-hotels"] });
    const flag = out.unresolved.find((u) => u.field === "extraAccommodations" && u.problemCode === "TOUR_OPERATOR_UNKNOWN");
    expect(flag).toMatchObject({ isellValue: "Test Beds", message: "Pick the operator once — Travana will remember it for next time." });
    expect(out.extraRowSuppliers).toEqual([
      { bookingRef: "5550011", checkInDate: "2027-05-09", supplierText: "Test Beds Limited", operatorId: "" },
      { bookingRef: "5550012", checkInDate: "2027-05-18", supplierText: "Test Beds Limited", operatorId: "op-hotels" },
    ]);
  });

  it("resolved row operators are not flagged", () => {
    expect(build(cruise(), CRUISE_LOOKUPS).unresolved.map((u) => u.problemCode)).not.toContain("TOUR_OPERATOR_UNKNOWN");
  });
});
