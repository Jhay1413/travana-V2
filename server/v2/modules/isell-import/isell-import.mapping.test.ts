import { describe, expect, it } from "vitest";
import type { IsellBookingRead } from "@shared/isell-check/isell-reader.contract";
import type { IsellOverview, IsellOverviewElement } from "@shared/isell-import/isell-overview.contract";
import { fixture } from "../isell-reader/isell-reader.fixtures";
import { parseOverview } from "../isell-reader/isell-reader.overview-parser";
import {
  ageOn,
  airportCodesOf,
  foldName,
  holidayKindOf,
  hotelNameCandidates,
  isConfidentClientMatch,
  isCancelledInIsell,
  looksLikeCruise,
  leadPhoneOf,
  mainElement,
  pickLeadIndex,
  planImport,
  snapshotOf,
  splitFlights,
  stripLegalSuffix,
} from "./isell-import.mapping";
import type { ClientResolution, ImportLookups } from "./isell-import.types";

const READ: IsellBookingRead = {
  haysRef: "HAY-1000001",
  isellBookingId: "10000001",
  bookedOn: "2026-03-05",
  departureDate: "2027-09-11",
  bookingStatus: "Confirmed",
  dueDate: "2027-07-12",
  balanceDuePence: 120000,
  tradingName: "Test Travel Deals",
  receipts: [{ id: "20000001", date: "2026-03-05", method: "Visa Debit", totalPence: 150000, cardFeePence: 0, unapportionedPence: 150000 }],
  refunds: [],
};

const LOOKUPS: ImportLookups = {
  holidayTypes: [
    { id: "ht-package", name: "Package Holiday" },
    { id: "ht-hotel", name: "Hotel Only" },
    { id: "ht-flight", name: " Flight  Only " },
    { id: "ht-cruise", name: "Cruise Package" },
  ],
  operatorId: "op-1",
  accommodationId: "acc-1",
  boardBasisId: "board-1",
  airportIds: { LGW: "ap-lgw", PMI: "ap-pmi" },
};

const NEW_CLIENT: ClientResolution = { kind: "new" };
const EXISTING: ClientResolution = { kind: "existing", clientId: "client-1" };

const pkg = (): IsellOverview => parseOverview(fixture("overview-package.html"));
const plan = (overview: IsellOverview, over: Partial<{ lookups: ImportLookups; choices: Parameters<typeof planImport>[0]["choices"]; client: ClientResolution }> = {}) =>
  planImport({ overview, read: READ, lookups: over.lookups ?? LOOKUPS, choices: over.choices ?? {}, client: over.client ?? NEW_CLIENT });

function withFirstElement(o: IsellOverview, patch: Partial<IsellOverviewElement>): IsellOverview {
  const [first, ...rest] = o.elements;
  if (first.kind === "unknown") throw new Error("fixture element is readable");
  return { ...o, elements: [{ ...first, ...patch }, ...rest] };
}

describe("small helpers", () => {
  it("strips legal suffixes only", () => {
    expect(stripLegalSuffix("Easyjet Holidays Limited")).toBe("Easyjet Holidays");
    expect(stripLegalSuffix("Jet2.com Ltd.")).toBe("Jet2.com");
    expect(stripLegalSuffix("Test Beds, Limited")).toBe("Test Beds");
    expect(stripLegalSuffix("Limited Edition Travel")).toBe("Limited Edition Travel");
  });
  it("tries the hotel name as shown, then without a trailing note", () => {
    expect(hotelNameCandidates("Hotel Test Sol (adults and families)")).toEqual(["Hotel Test Sol (adults and families)", "Hotel Test Sol"]);
    expect(hotelNameCandidates("Hotel Test Mar")).toEqual(["Hotel Test Mar"]);
    expect(hotelNameCandidates(null)).toEqual([]);
  });
  it("computes whole years", () => {
    expect(ageOn("2016-06-05", "2027-09-11")).toBe(11);
    expect(ageOn("2016-09-12", "2027-09-11")).toBe(10);
    expect(ageOn(null, "2027-09-11")).toBeNull();
  });
  it("picks the lead: the marked one, the only passenger, or the staff's pick", () => {
    const pax = pkg().passengers;
    expect(pickLeadIndex(pax, {})).toBe(0);
    expect(pickLeadIndex(pax.map((p) => ({ ...p, lead: false })), {})).toBeNull();
    expect(pickLeadIndex(pax.map((p) => ({ ...p, lead: true })), {})).toBeNull();
    expect(pickLeadIndex([{ ...pax[0], lead: false }], {})).toBe(0);
    expect(pickLeadIndex(pax.map((p) => ({ ...p, lead: false })), { leadIndex: 1 })).toBe(1);
    expect(pickLeadIndex(pax, { leadIndex: 9 })).toBe(0);
  });
  it("takes the lead's phone from the staff's entry, then mobile, then telephone, as a valid UK number", () => {
    const lead = { ...pkg().passengers[0], telephone: "01632 960001", mobile: "07700 900001" };
    expect(leadPhoneOf(lead, {})).toBe("07700900001");
    expect(leadPhoneOf({ ...lead, mobile: "12345" }, {})).toBe("01632960001");
    expect(leadPhoneOf({ ...lead, mobile: null, telephone: null }, {})).toBeNull();
    expect(leadPhoneOf({ ...lead, mobile: null, telephone: null }, { leadPhone: "07700 900009" })).toBe("07700900009");
  });
  it("splits the way out from the way back", () => {
    const els = pkg().elements[0];
    if (els.kind === "unknown") throw new Error("x");
    const { outbound, inbound } = splitFlights(els.flights);
    expect(outbound.map((f) => f.flightNumber)).toEqual(["1001"]);
    expect(inbound.map((f) => f.flightNumber)).toEqual(["1002"]);
  });
  it("keeps connecting legs on the same way", () => {
    const f = (n: string, dep: string, arr: string, d: string, a: string) => ({ flightNumber: n, departureAirport: dep, departureDateTime: d, arrivalAirport: arr, arrivalDateTime: a });
    const legs = [f("1", "LGW", "AMS", "2027-09-11T06:00", "2027-09-11T08:00"), f("2", "AMS", "PMI", "2027-09-11T10:00", "2027-09-11T12:30"), f("3", "PMI", "LGW", "2027-09-18T12:00", "2027-09-18T14:00")];
    const { outbound, inbound } = splitFlights(legs);
    expect(outbound.map((l) => l.flightNumber)).toEqual(["1", "2"]);
    expect(inbound.map((l) => l.flightNumber)).toEqual(["3"]);
  });
  it("derives the holiday kind from what is there", () => {
    expect(holidayKindOf(pkg())).toBe("package");
    expect(holidayKindOf(parseOverview(fixture("overview-hotel-only.html")))).toBe("hotel-only");
    expect(holidayKindOf(parseOverview(fixture("overview-flight-only.html")))).toBe("flight-only");
    expect(holidayKindOf({ ...pkg(), elements: [] })).toBeNull();
  });
  it("lists the airports of every flight", () => {
    expect(airportCodesOf(pkg()).sort()).toEqual(["LGW", "PMI"]);
  });
  it("sees a cancelled booking on either page", () => {
    expect(isCancelledInIsell(parseOverview(fixture("overview-cancelled.html")), READ)).toBe(true);
    expect(isCancelledInIsell(pkg(), { ...READ, bookingStatus: "Cancelled" })).toBe(true);
    expect(isCancelledInIsell(pkg(), READ)).toBe(false);
  });
});

describe("planImport: a clean package", () => {
  const result = plan(pkg());

  it("has no problem and a plan", () => {
    expect(result.problems).toEqual([]);
    expect(result.plan).not.toBeNull();
  });

  it("copies the owner's money rules: Total Cost as the price, iSell Profit as the commission, no discounts or service charge", () => {
    expect(result.plan?.booking).toMatchObject({
      hays_ref: "HAY-1000001",
      supplier_ref: "7770001",
      holiday_type_id: "ht-package",
      travel_date: "2027-09-11",
      num_of_nights: 7,
      adult: 2,
      child: 1,
      infant: 0,
      sales_price: "2400.00",
      package_commission: "300.00",
      discounts: "0.00",
      service_charge: "0.00",
      price_per_person: "800.00",
      transfer_type: "none",
      main_tour_operator_id: "op-1",
    });
  });

  it("uses iSell's Booked On and Due Date", () => {
    expect(result.plan?.bookedOn).toBe("2026-03-05");
    expect(result.plan?.dueDate).toBe("2027-07-12");
  });

  it("builds the flights, hotel and the child's age (at departure)", () => {
    expect(result.plan?.outboundFlight).toEqual({ flightNumber: "1001", departingAirportId: "ap-lgw", arrivalAirportId: "ap-pmi", departureDateTime: "2027-09-11T06:50", arrivalDateTime: "2027-09-11T10:35" });
    expect(result.plan?.inboundFlight).toMatchObject({ flightNumber: "1002", departingAirportId: "ap-pmi", arrivalAirportId: "ap-lgw" });
    expect(result.plan?.primaryAccommodation).toEqual({
      accommodationId: "acc-1",
      boardBasisId: "board-1",
      roomType: "TST01 - Test Double Room",
      checkIn: "2027-09-11",
      nights: 7,
      bookingRef: "5550001",
      tourOperatorId: "op-1",
    });
    expect(result.plan?.childAges).toEqual([11]);
    expect(result.plan?.transfers).toEqual([]);
  });

  it("keeps the lead apart from the other passengers", () => {
    expect(result.plan?.lead).toEqual({ title: "Mr", firstName: "Test", surname: "Customer", dateOfBirth: "1985-02-01", email: "test.customer@example.test", phone: "07700900001" });
    expect(result.plan?.otherPassengers.map((p) => [p.firstName, p.surname, p.type])).toEqual([
      ["Test", "Spouse", "adult"],
      ["Test", "Child", "child"],
    ]);
  });

  it("a snapshot holds no personal data", () => {
    const snap = JSON.stringify(snapshotOf(pkg(), READ, "10000001"));
    for (const forbidden of ["Customer", "Spouse", "Child", "1985", "07700", "example.test"]) expect(snap).not.toContain(forbidden);
    expect(JSON.parse(snap)).toMatchObject({ reference: "HAY-1000001", adults: 2, children: 1, receiptCount: 1, holidayKind: "package", totalCostPence: 240000, profitPence: 30000 });
  });
});

describe("planImport: other holiday shapes", () => {
  it("hotel only with a transfer", () => {
    const r = plan(parseOverview(fixture("overview-hotel-only.html")));
    expect(r.problems).toEqual([]);
    expect(r.plan?.holidayKind).toBe("hotel-only");
    expect(r.plan?.booking.holiday_type_id).toBe("ht-hotel");
    expect(r.plan?.outboundFlight).toBeNull();
    // The hotel says "Transfers Included: Yes" and there is a transfer element: both are recorded.
    expect(r.plan?.transfers).toHaveLength(2);
  });
  it("flight only: no hotel, nights from the flight dates, the Flight Only type found despite spacing", () => {
    const r = plan(parseOverview(fixture("overview-flight-only.html")));
    expect(r.problems).toEqual([]);
    expect(r.plan?.holidayKind).toBe("flight-only");
    expect(r.plan?.booking.holiday_type_id).toBe("ht-flight");
    expect(r.plan?.primaryAccommodation).toBeNull();
    expect(r.plan?.booking.num_of_nights).toBe(7);
    expect(r.plan?.booking.sales_price).toBe("900.00");
  });
});

describe("planImport: what is unclear goes to the check screen (and nothing is created)", () => {
  it("an operator that is not in the agency's list", () => {
    const r = plan(pkg(), { lookups: { ...LOOKUPS, operatorId: null } });
    expect(r.problems).toEqual(["TOUR_OPERATOR_UNKNOWN"]);
    expect(r.plan).toBeNull();
    expect(r.unmatched.tourOperator).toBe("Test Operator Holidays");
  });
  it("a hotel, board basis and airports missing from the catalogue", () => {
    const r = plan(pkg(), { lookups: { ...LOOKUPS, accommodationId: null, boardBasisId: null, airportIds: { LGW: null, PMI: "ap-pmi" } } });
    expect(r.problems).toEqual(expect.arrayContaining(["ACCOMMODATION_UNKNOWN", "BOARD_BASIS_UNKNOWN", "AIRPORT_UNKNOWN"]));
    expect(r.unmatched).toEqual({ tourOperator: null, hotel: "Hotel Test Sol (adults and families)", boardBasis: "All Inclusive", airports: ["LGW"] });
  });
  it("the staff's picks settle them", () => {
    const r = plan(pkg(), {
      lookups: { ...LOOKUPS, operatorId: null, accommodationId: null, boardBasisId: null, airportIds: { LGW: null, PMI: null } },
      choices: { tourOperatorId: "op-9", accommodationId: "acc-9", boardBasisId: "board-9", airportIds: { LGW: "ap-1", PMI: "ap-2" } },
    });
    expect(r.problems).toEqual([]);
    expect(r.plan?.booking.main_tour_operator_id).toBe("op-9");
    expect(r.plan?.primaryAccommodation?.accommodationId).toBe("acc-9");
    expect(r.plan?.outboundFlight?.departingAirportId).toBe("ap-1");
  });
  it("a missing operator reference", () => {
    const o = withFirstElement(pkg(), { operatorReference: null, supplierReference: null });
    expect(plan(o).problems).toEqual(["SUPPLIER_REF_MISSING"]);
    // Live pages have only a Booking Reference: it stands in for the operator reference.
    expect(plan(withFirstElement(pkg(), { operatorReference: null, supplierReference: "5550001" })).plan?.booking.supplier_ref).toBe("5550001");
    expect(plan(o, { choices: { supplierRef: "ABC123" } }).plan?.booking.supplier_ref).toBe("ABC123");
  });
  it("a holiday type that cannot be told", () => {
    const empty = { ...pkg(), elements: [] };
    expect(plan(empty).problems).toEqual(expect.arrayContaining(["HOLIDAY_TYPE_UNKNOWN", "ELEMENTS_MISSING"]));
    expect(plan(pkg(), { lookups: { ...LOOKUPS, holidayTypes: [] } }).problems).toEqual(["HOLIDAY_TYPE_UNKNOWN"]);
    expect(plan(pkg(), { lookups: { ...LOOKUPS, holidayTypes: [] }, choices: { holidayTypeId: "ht-x" } }).plan?.booking.holiday_type_id).toBe("ht-x");
  });
  it("a new client needs a phone; an existing one does not", () => {
    const o = parseOverview(fixture("overview-no-lead-phone.html"));
    expect(plan(o).problems).toEqual(["LEAD_PHONE_MISSING"]);
    expect(plan(o, { client: EXISTING }).problems).toEqual([]);
    expect(plan(o, { choices: { leadPhone: "07700 900123" } }).plan?.lead.phone).toBe("07700900123");
  });
  it("several matching clients", () => {
    expect(plan(pkg(), { client: { kind: "ambiguous" } }).problems).toEqual(["CLIENT_MATCH_MULTIPLE"]);
  });
  it("no marked lead, or a lead without a name", () => {
    const noLead = { ...pkg(), passengers: pkg().passengers.map((p) => ({ ...p, lead: false })) };
    expect(plan(noLead).problems).toEqual(["LEAD_MISSING"]);
    expect(plan(noLead, { choices: { leadIndex: 0 } }).problems).toEqual([]);
    const noName = { ...pkg(), passengers: [{ ...pkg().passengers[0], lastName: "" }] };
    expect(plan(noName).problems).toEqual(["LEAD_NAME_MISSING"]);
    expect(plan(noName, { choices: { leadLastName: "Customer" } }).problems).toEqual([]);
  });
  it("no passengers", () => {
    expect(plan({ ...pkg(), passengers: [] }).problems).toContain("PASSENGERS_MISSING");
  });
  it("a child with no date of birth needs an age", () => {
    const o = { ...pkg(), passengers: pkg().passengers.map((p) => (p.type === "child" ? { ...p, dateOfBirth: null } : p)) };
    expect(plan(o).problems).toEqual(["CHILD_AGE_MISSING"]);
    expect(plan(o, { choices: { childAges: [9] } }).plan?.childAges).toEqual([9]);
  });
  it("money that cannot be read", () => {
    expect(plan({ ...pkg(), financials: { ...pkg().financials, totalCost: null } }).problems).toEqual(["MONEY_MISSING"]);
    expect(plan({ ...pkg(), financials: { ...pkg().financials, profit: null } }).problems).toEqual(["MONEY_MISSING"]);
  });
  it("a part that could not be read is left out until the staff confirm", () => {
    const o = parseOverview(fixture("overview-unknown-element.html"));
    expect(plan(o).problems).toEqual(["ELEMENT_NOT_READ"]);
    const confirmed = plan(o, { choices: { confirmElements: true } });
    expect(confirmed.problems).toEqual([]);
    expect(confirmed.plan).not.toBeNull();
  });
  it("a part read by the AI always needs a check", () => {
    const ai: IsellOverviewElement = { ...(pkg().elements[0] as IsellOverviewElement), fromAi: true };
    const o = { ...pkg(), elements: [ai] };
    expect(plan(o).problems).toEqual(["ELEMENT_FROM_AI"]);
    expect(plan(o, { choices: { confirmElements: true } }).problems).toEqual([]);
  });
});

describe("isConfidentClientMatch (owner rule: surname, or email AND phone)", () => {
  const lead = { lastName: "O'Brien", email: "a.b@example.test", phone: "07700 900001" };
  const client = (over: Partial<{ surename: string; email: string | null; phoneNumber: string }> = {}) => ({ surename: "Smith", email: null, phoneNumber: "07700911111", ...over });
  it("the same surname, ignoring case, accents and punctuation", () => {
    expect(isConfidentClientMatch(client({ surename: "O’BRIEN" }), lead)).toBe(true);
    expect(isConfidentClientMatch(client({ surename: "Obrién" }), lead)).toBe(true);
  });
  it("another surname needs BOTH the email and the phone to match", () => {
    expect(isConfidentClientMatch(client({ email: "A.B@example.test" }), lead)).toBe(false);
    expect(isConfidentClientMatch(client({ phoneNumber: "+44 7700 900001" }), lead)).toBe(false);
    expect(isConfidentClientMatch(client({ email: "A.B@example.test", phoneNumber: "+44 7700 900001" }), lead)).toBe(true);
  });
  it("a lead with no surname or no phone never matches on emptiness", () => {
    expect(isConfidentClientMatch(client({ surename: "" }), { lastName: "", email: null, phone: null })).toBe(false);
    expect(isConfidentClientMatch(client({ email: "a.b@example.test", phoneNumber: "" }), { ...lead, phone: null })).toBe(false);
  });
  it("folds names to lower-case letters and digits", () => {
    expect(foldName(" Mc-Dönald ")).toBe("mcdonald");
    expect(foldName(null)).toBe("");
  });
  it("an unclear single candidate is a problem for the staff", () => {
    expect(plan(pkg(), { client: { kind: "check" } }).problems).toEqual(["CLIENT_MATCH_CHECK"]);
  });
});

describe("cruise and hot tub break detection", () => {
  const cruiseO = (): IsellOverview => parseOverview(fixture("overview-cruise.html"));
  const hotTubO = (): IsellOverview => parseOverview(fixture("overview-hot-tub.html"));
  const TYPES = [...LOOKUPS.holidayTypes, { id: "ht-hottub", name: "Hot Tub Break" }];

  it("any cruise element is a cruise package, whatever hotels surround it", () => {
    expect(holidayKindOf(cruiseO())).toBe("cruise");
  });
  it("a hotel is a hot tub break only when the catalogue says it is a lodge (found or several fit)", () => {
    expect(holidayKindOf(hotTubO())).toBe("hotel-only");
    expect(holidayKindOf(hotTubO(), { state: "matched", lodgeId: "l", parkId: null })).toBe("hot-tub");
    expect(holidayKindOf(hotTubO(), { state: "ambiguous" })).toBe("hot-tub");
  });
  it("the cruise element is the main element (its supplier is the cruise line's operator)", () => {
    expect(mainElement(cruiseO())?.kind).toBe("cruise");
  });

  it("the one-click import never creates a cruise: it stops with CRUISE_USE_BOOKING_FORM", () => {
    const r = plan(cruiseO(), { lookups: { ...LOOKUPS, holidayTypes: [...TYPES, { id: "ht-c", name: "Cruise Package" }] }, client: EXISTING });
    expect(r.problems).toContain("CRUISE_USE_BOOKING_FORM");
    expect(r.plan).toBeNull();
  });

  it("a matched lodge creates a hot tub break: the Hot Tub Break type, the lodge, no hotel and no hotel problems", () => {
    const r = planImport({ overview: hotTubO(), read: READ, lookups: { ...LOOKUPS, holidayTypes: TYPES, accommodationId: null, boardBasisId: null, lodge: { state: "matched", lodgeId: "lodge-1", parkId: "p-1" } }, choices: {}, client: EXISTING });
    expect(r.problems).toEqual([]);
    expect(r.plan?.holidayKind).toBe("hot-tub");
    expect(r.plan?.booking).toMatchObject({ holiday_type_id: "ht-hottub", lodge_id: "lodge-1", num_of_nights: 4 });
    expect(r.plan?.primaryAccommodation).toBeNull();
  });

  it("several fitting lodges stop at LODGE_UNKNOWN; the staff's lodge pick settles it", () => {
    const lookups: ImportLookups = { ...LOOKUPS, holidayTypes: TYPES, accommodationId: null, boardBasisId: null, lodge: { state: "ambiguous" } };
    expect(planImport({ overview: hotTubO(), read: READ, lookups, choices: {}, client: EXISTING }).problems).toContain("LODGE_UNKNOWN");
    const picked = planImport({ overview: hotTubO(), read: READ, lookups, choices: { lodgeId: "lodge-9" }, client: EXISTING });
    expect(picked.problems).toEqual([]);
    expect(picked.plan?.booking.lodge_id).toBe("lodge-9");
  });

  it("an operator that mostly sells hot tub breaks with no lodge found is a suggestion, never a silent choice; a holiday type pick settles it", () => {
    const lookups: ImportLookups = { ...LOOKUPS, holidayTypes: TYPES, suggestHotTub: true, lodge: null };
    const r = planImport({ overview: hotTubO(), read: READ, lookups, choices: {}, client: EXISTING });
    expect(r.problems).toContain("HOLIDAY_TYPE_SUGGESTED");
    expect(r.plan).toBeNull();
    expect(planImport({ overview: hotTubO(), read: READ, lookups, choices: { holidayTypeId: "ht-hotel" }, client: EXISTING }).problems).not.toContain("HOLIDAY_TYPE_SUGGESTED");
  });

  it("picking the Hot Tub Break type with no lodge found asks for the lodge", () => {
    const lookups: ImportLookups = { ...LOOKUPS, holidayTypes: TYPES, lodge: null };
    expect(planImport({ overview: hotTubO(), read: READ, lookups, choices: { holidayTypeId: "ht-hottub" }, client: EXISTING }).problems).toContain("LODGE_UNKNOWN");
  });
});

describe("review fixes: unread cruise, the staff's holiday type", () => {
  const TYPES2 = [...LOOKUPS.holidayTypes, { id: "ht-hottub", name: "Hot Tub Break" }];
  const hotTubO = (): IsellOverview => parseOverview(fixture("overview-hot-tub.html"));

  it("an element the parser could not read that names Cruise, Embarkation or Disembarkation still makes the booking a cruise", () => {
    expect(looksLikeCruise("Excursion | X | Cruise | Test Cruises Ltd\nClone: Edit")).toBe(true);
    expect(looksLikeCruise("Hotel | X | Name\nEmbarkation: somewhere")).toBe(true);
    expect(looksLikeCruise("Insurance | X | Test Cover Limited")).toBe(false);
    expect(looksLikeCruise("Hotel | X | Name\nDescription: a cruise ship view")).toBe(false);
    const o = { ...pkg(), elements: [...pkg().elements, { kind: "unknown" as const, text: "Hotel | X | Cruise | Test Cruises Ltd" }] };
    expect(holidayKindOf(o)).toBe("cruise");
    const r = plan(o);
    expect(r.problems).toContain("CRUISE_USE_BOOKING_FORM");
  });

  it("a staff-picked ordinary type on a lodge booking needs the hotel and board like any hotel (and writes no lodge)", () => {
    const lookups: ImportLookups = { ...LOOKUPS, holidayTypes: TYPES2, accommodationId: null, boardBasisId: null, lodge: { state: "matched", lodgeId: "lodge-1", parkId: null } };
    const r = planImport({ overview: hotTubO(), read: READ, lookups, choices: { holidayTypeId: "ht-hotel" }, client: EXISTING });
    expect(r.problems).toEqual(expect.arrayContaining(["ACCOMMODATION_UNKNOWN", "BOARD_BASIS_UNKNOWN"]));
    expect(r.problems).not.toContain("LODGE_UNKNOWN");
    const ok = planImport({ overview: hotTubO(), read: READ, lookups: { ...lookups, accommodationId: "acc-1", boardBasisId: "board-1" }, choices: { holidayTypeId: "ht-hotel" }, client: EXISTING });
    expect(ok.plan?.booking.lodge_id).toBeUndefined();
    expect(ok.plan?.holidayKind).toBe("hotel-only");
    expect(ok.plan?.primaryAccommodation).not.toBeNull();
  });

  it("a staff-picked Hot Tub Break type writes the lodge only when one matched", () => {
    const lookups: ImportLookups = { ...LOOKUPS, holidayTypes: TYPES2, accommodationId: null, boardBasisId: null, lodge: { state: "matched", lodgeId: "lodge-1", parkId: null } };
    expect(planImport({ overview: hotTubO(), read: READ, lookups, choices: { holidayTypeId: "ht-hottub" }, client: EXISTING }).plan?.booking.lodge_id).toBe("lodge-1");
  });

  it("a flight only booking or a cruise is never offered the hot tub suggestion", () => {
    const lookups: ImportLookups = { ...LOOKUPS, suggestHotTub: true, lodge: null };
    expect(planImport({ overview: parseOverview(fixture("overview-flight-only.html")), read: READ, lookups, choices: {}, client: EXISTING }).problems).not.toContain("HOLIDAY_TYPE_SUGGESTED");
  });

  it("the snapshot records the kind the import decided", () => {
    expect(snapshotOf(hotTubO(), READ, "1", "hot-tub").holidayKind).toBe("hot-tub");
    expect(snapshotOf(hotTubO(), READ, "1").holidayKind).toBe("hotel-only");
  });
});
