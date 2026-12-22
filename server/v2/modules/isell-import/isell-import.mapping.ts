import { normaliseHolidayTypeName } from "@shared/quote-form/holiday-kind";
import type { IsellBookingRead } from "@shared/isell-check/isell-reader.contract";
import type { IsellHolidayKind, IsellImportProblemCode, IsellImportResolveInput, IsellImportSnapshot } from "@shared/isell-import/isell-import.contract";
import type { IsellOverview, IsellOverviewElement, IsellOverviewFlight, IsellOverviewPassenger } from "@shared/isell-import/isell-overview.contract";
import { normalizePhoneNumber } from "@shared/phone";
import { stripLegalSuffix } from "@shared/isell-import/isell-supplier-name";
import type { ClientResolution, ImportLookups, LodgeLookup, ImportPlan, PlannedAccommodation, PlannedFlight, PlannedPassenger, PlanResult } from "./isell-import.types";

// The pure heart of "New booking from HAY": what iSell shows -> what Travana would create, and what is unclear. No I/O. Owner
// rules (21 Dec): sales price = iSell Total Cost, commission = iSell Profit, discounts and service charge 0, line items carry no
// commission, nothing is ever added to a catalogue (an unknown name is a staff pick), a due date is copied, the booking date is
// iSell's Booked On.

export const HOLIDAY_TYPE_NAMES: Record<IsellHolidayKind, string> = { package: "package holiday", "hotel-only": "hotel only", "flight-only": "flight only", cruise: "cruise package", "hot-tub": "hot tub break" };

// The legal-suffix stripper is shared with the client (remembered operators): see shared/isell-import/isell-supplier-name.ts.
export { stripLegalSuffix };

/** The names to try for a hotel: as shown, then without a trailing "(...)" note. Never invented, never fuzzy. */
export function hotelNameCandidates(name: string | null): string[] {
  const full = (name ?? "").replace(/\s+/g, " ").trim();
  if (!full) return [];
  const withoutNote = full.replace(/\s*\([^)]*\)\s*$/, "").trim();
  return Array.from(new Set([full, withoutNote].filter((n) => n.length > 0)));
}

/** Letters only, lower case, accents folded: "O’Brien", "OBRIEN" and "Ó Brien" are the same surname. */
export function foldName(text: string | null | undefined): string {
  return (text ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]/g, "");
}

const lastDigits = (phone: string | null | undefined): string => (phone ?? "").replace(/\D/g, "").slice(-8);

/**
 * Owner rule: an existing client is attached automatically only when the surname equals the iSell lead's surname, or BOTH the
 * email and the phone match. Anything else is a suggestion for the staff to check.
 */
export function isConfidentClientMatch(
  client: { surename: string; email: string | null; phoneNumber: string },
  lead: { lastName: string; email: string | null; phone: string | null },
): boolean {
  const surname = foldName(lead.lastName);
  if (surname !== "" && foldName(client.surename) === surname) return true;
  const email = (lead.email ?? "").trim().toLowerCase();
  const emailMatches = email !== "" && (client.email ?? "").trim().toLowerCase() === email;
  const tail = lastDigits(lead.phone);
  const phoneMatches = tail.length >= 7 && lastDigits(client.phoneNumber) === tail;
  return emailMatches && phoneMatches;
}

const penceToText = (pence: number): string => (pence / 100).toFixed(2);

/** Whole years between two YYYY-MM-DD days (birth day to the given day), or null. */
export function ageOn(dateOfBirth: string | null, onDay: string): number | null {
  if (!dateOfBirth) return null;
  const [by, bm, bd] = dateOfBirth.split("-").map(Number);
  const [y, m, d] = onDay.split("-").map(Number);
  if ([by, bm, bd, y, m, d].some((n) => !Number.isFinite(n))) return null;
  let age = y - by;
  if (m < bm || (m === bm && d < bd)) age -= 1;
  return age < 0 ? null : age;
}

type Readable = IsellOverviewElement;
const readable = (e: IsellOverview["elements"][number]): e is Readable => e.kind !== "unknown";

/** The element that decides the holiday: the first with a hotel, else the first with flights, else the first readable one. */
export function mainElement(overview: IsellOverview): Readable | null {
  const els = overview.elements.filter(readable);
  // A cruise decides the booking (its supplier is the cruise line's operator), whatever hotels sit around it.
  return els.find((e) => e.kind === "cruise") ?? els.find((e) => e.hotelName) ?? els.find((e) => e.flights.length > 0) ?? els[0] ?? null;
}

/**
 * True when an element the parser could not read looks like a cruise (its type cell is "Cruise", or it names an Embarkation or
 * Disembarkation). Such a booking is still a cruise: it is never typed as anything else, and the AI never reads that element.
 */
export function looksLikeCruise(text: string): boolean {
  const firstLine = text.split("\n")[0] ?? "";
  return /(^|\|)\s*cruise\s*(\||$)/i.test(firstLine) || /\b(embarkation|disembarkation)\b/i.test(text);
}

export function hasUnreadCruise(overview: IsellOverview): boolean {
  return overview.elements.some((e) => e.kind === "unknown" && looksLikeCruise(e.text));
}

/**
 * The holiday type: any cruise element (even one that could not be read) is a cruise package; else a hotel that is a catalogue LODGE (found or ambiguous) is a hot
 * tub break; else package / hotel only / flight only from what is there. The lodge comes from the catalogue lookup.
 */
export function holidayKindOf(overview: IsellOverview, lodge: LodgeLookup | null = null): IsellHolidayKind | null {
  const els = overview.elements.filter(readable);
  if (els.some((e) => e.kind === "cruise") || hasUnreadCruise(overview)) return "cruise";
  const hotel = els.some((e) => e.hotelName);
  const flights = els.some((e) => e.flights.length > 0);
  if (hotel && lodge) return "hot-tub";
  if (hotel && flights) return "package";
  if (hotel) return "hotel-only";
  if (flights) return "flight-only";
  return null;
}

/** Every flight of every element, in departure order. */
export function allFlights(overview: IsellOverview): IsellOverviewFlight[] {
  return overview.elements
    .filter(readable)
    .flatMap((e) => e.flights)
    .sort((a, b) => (a.departureDateTime ?? "").localeCompare(b.departureDateTime ?? ""));
}

/** The IATA codes of every flight (the airports staff may have to pick). */
export function airportCodesOf(overview: IsellOverview): string[] {
  return Array.from(new Set(allFlights(overview).flatMap((f) => [f.departureAirport, f.arrivalAirport]).filter((c): c is string => !!c)));
}

/** Splits flights into the way out and the way back: a leg continues the outbound while it leaves from where the last one landed, within a day. */
export function splitFlights(flights: IsellOverviewFlight[]): { outbound: IsellOverviewFlight[]; inbound: IsellOverviewFlight[] } {
  if (flights.length === 0) return { outbound: [], inbound: [] };
  const outbound = [flights[0]];
  let i = 1;
  while (i < flights.length) {
    const prev = outbound[outbound.length - 1];
    const next = flights[i];
    const sameChain = !!prev.arrivalAirport && prev.arrivalAirport === next.departureAirport && hoursBetween(prev.arrivalDateTime, next.departureDateTime) <= 24;
    if (!sameChain) break;
    outbound.push(next);
    i += 1;
  }
  return { outbound, inbound: flights.slice(i) };
}

function hoursBetween(a: string | null, b: string | null): number {
  if (!a || !b) return Number.POSITIVE_INFINITY;
  const diff = (Date.parse(`${b}:00Z`) - Date.parse(`${a}:00Z`)) / 3_600_000;
  return diff < 0 ? Number.POSITIVE_INFINITY : diff;
}

function plannedFlight(f: IsellOverviewFlight, airports: Record<string, string | null>, choices: IsellImportResolveInput): PlannedFlight | null {
  const dep = f.departureAirport ? (choices.airportIds?.[f.departureAirport] ?? airports[f.departureAirport] ?? null) : null;
  const arr = f.arrivalAirport ? (choices.airportIds?.[f.arrivalAirport] ?? airports[f.arrivalAirport] ?? null) : null;
  if (!dep || !arr) return null;
  return { flightNumber: f.flightNumber, departingAirportId: dep, arrivalAirportId: arr, departureDateTime: f.departureDateTime, arrivalDateTime: f.arrivalDateTime };
}

/** Which passenger leads: the one iSell marks (when exactly one), the only passenger, or the staff's pick. */
export function pickLeadIndex(passengers: IsellOverviewPassenger[], choices: IsellImportResolveInput): number | null {
  if (choices.leadIndex !== undefined && choices.leadIndex >= 0 && choices.leadIndex < passengers.length) return choices.leadIndex;
  const marked = passengers.map((p, i) => (p.lead ? i : -1)).filter((i) => i >= 0);
  if (marked.length === 1) return marked[0];
  if (marked.length === 0 && passengers.length === 1) return 0;
  return null;
}

/** The lead's UK phone in its stored form: the staff's entry, else the mobile, else the telephone. */
export function leadPhoneOf(lead: IsellOverviewPassenger, choices: IsellImportResolveInput): string | null {
  for (const raw of [choices.leadPhone, lead.mobile, lead.telephone]) {
    const phone = normalizePhoneNumber(raw ?? null);
    if (phone) return phone;
  }
  return null;
}

export interface PlanInput {
  overview: IsellOverview;
  read: IsellBookingRead;
  lookups: ImportLookups;
  choices: IsellImportResolveInput;
  client: ClientResolution;
}

/** Decides what to create and what is unclear. `plan` is set only when nothing is unclear. */
export function planImport(input: PlanInput): PlanResult {
  const { overview, read, lookups, choices, client } = input;
  const problems = new Set<IsellImportProblemCode>();
  const unmatched: PlanResult["unmatched"] = { tourOperator: null, hotel: null, boardBasis: null, airports: [] };

  // ----- passengers and the lead
  const pax = overview.passengers;
  if (pax.length === 0) problems.add("PASSENGERS_MISSING");
  const leadIndex = pickLeadIndex(pax, choices);
  if (pax.length > 0 && leadIndex === null) problems.add("LEAD_MISSING");
  const leadPax = leadIndex === null ? null : pax[leadIndex];
  const firstName = (choices.leadFirstName?.trim() || leadPax?.firstName || "").trim();
  const lastName = (choices.leadLastName?.trim() || leadPax?.lastName || "").trim();
  if (leadPax && (firstName === "" || lastName === "")) problems.add("LEAD_NAME_MISSING");
  const phone = leadPax ? leadPhoneOf(leadPax, choices) : null;
  // An existing client already has a phone: only a NEW client needs one from iSell.
  if (leadPax && client.kind === "new" && !phone) problems.add("LEAD_PHONE_MISSING");
  if (client.kind === "ambiguous") problems.add("CLIENT_MATCH_MULTIPLE");
  if (client.kind === "check") problems.add("CLIENT_MATCH_CHECK");

  // ----- elements
  const unknown = overview.elements.filter((e) => e.kind === "unknown");
  if (unknown.length > 0) problems.add("ELEMENT_NOT_READ");
  if (overview.elements.some((e) => e.kind !== "unknown" && e.fromAi)) problems.add("ELEMENT_FROM_AI");
  if (choices.confirmElements === true) {
    problems.delete("ELEMENT_NOT_READ");
    problems.delete("ELEMENT_FROM_AI");
  }
  const main = mainElement(overview);
  if (!main) problems.add("ELEMENTS_MISSING");

  // ----- holiday type
  // A lodge the staff picked on the check screen counts as found.
  const lodge: LodgeLookup | null = choices.lodgeId ? { state: "matched", lodgeId: choices.lodgeId, parkId: null } : (lookups.lodge ?? null);
  const kind = holidayKindOf(overview, lodge);
  let holidayTypeId: string | null = choices.holidayTypeId ?? null;
  if (!holidayTypeId && kind) holidayTypeId = lookups.holidayTypes.find((t) => normaliseHolidayTypeName(t.name) === HOLIDAY_TYPE_NAMES[kind])?.id ?? null;
  if (!holidayTypeId) problems.add("HOLIDAY_TYPE_UNKNOWN");
  // Cruises are filled from the booking form (cabin, ports and hotel stays need checking there): never created in one click.
  if (kind === "cruise") problems.add("CRUISE_USE_BOOKING_FORM");
  // Hot tub break: the lodge must be one catalogue lodge. Several that fit, or a hot tub type picked with none found: staff pick.
  const pickedHotTubType = !!choices.holidayTypeId && lookups.holidayTypes.some((t) => t.id === choices.holidayTypeId && normaliseHolidayTypeName(t.name) === HOLIDAY_TYPE_NAMES["hot-tub"]);
  // The staff's holiday type, when they picked one, decides whether this is a lodge booking; else the detected kind does.
  const isLodgeBooking = choices.holidayTypeId ? pickedHotTubType : kind === "hot-tub";
  if (isLodgeBooking && (lodge?.state !== "matched")) problems.add("LODGE_UNKNOWN");
  // The operator mostly sells hot tub breaks here but no lodge matched: suggest, never choose silently.
  // Only for a booking with a hotel (a package or hotel only); a flight only or a cruise is never suggested.
  if (!lodge && lookups.suggestHotTub && !choices.holidayTypeId && (kind === "package" || kind === "hotel-only")) problems.add("HOLIDAY_TYPE_SUGGESTED");
  const chosenKind: IsellHolidayKind = isLodgeBooking ? "hot-tub" : kind === "hot-tub" ? (holidayKindOf(overview) ?? "package") : (kind ?? "package");

  // ----- operator and supplier reference
  const operatorName = main?.supplier ? stripLegalSuffix(main.supplier) : null;
  const operatorId = choices.tourOperatorId ?? lookups.operatorId;
  if (main && !operatorId) {
    problems.add("TOUR_OPERATOR_UNKNOWN");
    unmatched.tourOperator = operatorName;
  }
  // Live pages show only a "Booking Reference" for the supplier (no separate operator reference): it is used when there is none.
  const supplierRef = (choices.supplierRef?.trim() || main?.operatorReference || main?.supplierReference || "").trim();
  if (main && supplierRef === "") problems.add("SUPPLIER_REF_MISSING");

  // ----- accommodation and board
  const hotelEl = overview.elements.filter(readable).find((e) => e.hotelName) ?? null;
  const accommodationId = choices.accommodationId ?? lookups.accommodationId;
  if (hotelEl && !accommodationId && !isLodgeBooking) {
    problems.add("ACCOMMODATION_UNKNOWN");
    unmatched.hotel = hotelEl.hotelName;
  }
  const boardId = choices.boardBasisId ?? lookups.boardBasisId;
  if (hotelEl?.boardBasis && !boardId && !isLodgeBooking) {
    problems.add("BOARD_BASIS_UNKNOWN");
    unmatched.boardBasis = hotelEl.boardBasis;
  }

  // ----- flights
  const flights = allFlights(overview);
  for (const code of airportCodesOf(overview)) {
    if (!(choices.airportIds?.[code] ?? lookups.airportIds[code])) {
      problems.add("AIRPORT_UNKNOWN");
      unmatched.airports.push(code);
    }
  }
  const split = splitFlights(flights);
  const outbound = split.outbound.map((f) => plannedFlight(f, lookups.airportIds, choices));
  const inbound = split.inbound.map((f) => plannedFlight(f, lookups.airportIds, choices));

  // ----- money
  const { totalCost, profit } = overview.financials;
  if (totalCost === null || totalCost < 0 || profit === null) problems.add("MONEY_MISSING");

  // ----- children
  const childAges: number[] = [];
  const staffAges = [...(choices.childAges ?? [])];
  for (const p of pax) {
    if (p.type !== "child") continue;
    const age = ageOn(p.dateOfBirth, overview.departureDate);
    if (age !== null) childAges.push(age);
    else {
      const given = staffAges.shift();
      if (given === undefined) problems.add("CHILD_AGE_MISSING");
      else childAges.push(given);
    }
  }

  const sorted = Array.from(problems);
  if (sorted.length > 0 || !leadPax || !main || !holidayTypeId || totalCost === null || profit === null) {
    return { problems: sorted, plan: null, unmatched, leadIndex };
  }

  const adults = pax.filter((p) => p.type === "adult").length;
  const children = pax.filter((p) => p.type === "child").length;
  const infants = pax.filter((p) => p.type === "infant").length;
  const nights = hotelEl?.nights ?? nightsFromFlights(split.outbound, split.inbound);
  const accommodation: PlannedAccommodation | null =
    hotelEl && accommodationId && !isLodgeBooking
      ? {
          accommodationId,
          boardBasisId: boardId,
          roomType: hotelEl.roomType,
          checkIn: hotelEl.fromDate,
          nights: hotelEl.nights ?? 0,
          bookingRef: hotelEl.supplierReference,
          tourOperatorId: operatorId,
        }
      : null;
  const transfers = overview.elements
    .filter(readable)
    .flatMap((e) => {
      if (e.kind === "transfer") return [{ bookingRef: e.supplierReference, note: (e.description || e.title || "Transfer").slice(0, 200) }];
      if (e.transfersIncluded === true) return [{ bookingRef: null, note: "Transfers included in the iSell booking" }];
      return [];
    });

  const sorter = (a: PlannedFlight | null): a is PlannedFlight => a !== null;
  const others: PlannedPassenger[] = pax
    .map((p, i) => ({ p, i }))
    .filter(({ i }) => i !== leadIndex)
    .map(({ p }) => ({ title: p.title, firstName: p.firstName, surname: p.lastName, dateOfBirth: p.dateOfBirth, type: p.type, isLead: false }));

  const total = adults + children;
  const plan: ImportPlan = {
    holidayKind: chosenKind,
    holidayTypeId,
    lead: { title: leadPax.title, firstName, surname: lastName, dateOfBirth: leadPax.dateOfBirth, email: leadPax.email, phone },
    otherPassengers: others,
    booking: {
      hays_ref: read.haysRef,
      supplier_ref: supplierRef,
      holiday_type_id: holidayTypeId,
      travel_date: overview.departureDate,
      num_of_nights: nights,
      adult: adults,
      child: children,
      infant: infants,
      sales_price: penceToText(totalCost),
      package_commission: penceToText(profit),
      discounts: "0.00",
      service_charge: "0.00",
      price_per_person: total > 0 ? (totalCost / 100 / total).toFixed(2) : "0.00",
      transfer_type: "none",
      main_tour_operator_id: operatorId,
      ...(isLodgeBooking && lodge?.state === "matched" ? { lodge_id: lodge.lodgeId } : {}),
    },
    bookedOn: overview.bookedOn,
    outboundFlight: outbound.filter(sorter)[0] ?? null,
    outboundConnectingLegs: outbound.filter(sorter).slice(1),
    inboundFlight: inbound.filter(sorter)[0] ?? null,
    inboundConnectingLegs: inbound.filter(sorter).slice(1),
    primaryAccommodation: accommodation,
    transfers,
    childAges,
    dueDate: overview.dueDate ?? read.dueDate,
  };
  return { problems: [], plan, unmatched, leadIndex };
}

export function nightsFromFlights(outbound: IsellOverviewFlight[], inbound: IsellOverviewFlight[]): number {
  const out = outbound[0]?.departureDateTime?.slice(0, 10);
  const back = inbound[inbound.length - 1]?.departureDateTime?.slice(0, 10);
  if (!out || !back) return 0;
  const days = Math.round((Date.parse(`${back}T00:00:00Z`) - Date.parse(`${out}T00:00:00Z`)) / 86_400_000);
  return days > 0 ? days : 0;
}

/** The facts of the import that hold no personal data (list, activity log, snapshot column). */
export function snapshotOf(overview: IsellOverview, read: IsellBookingRead, isellBookingId: string, holidayKind?: IsellHolidayKind | null): IsellImportSnapshot {
  return {
    reference: overview.reference,
    isellBookingId,
    bookedOn: overview.bookedOn,
    departureDate: overview.departureDate,
    dueDate: overview.dueDate,
    bookingStatus: overview.bookingStatus,
    totalCostPence: overview.financials.totalCost,
    profitPence: overview.financials.profit,
    adults: overview.passengers.filter((p) => p.type === "adult").length,
    children: overview.passengers.filter((p) => p.type === "child").length,
    infants: overview.passengers.filter((p) => p.type === "infant").length,
    elementKinds: overview.elements.map((e) => e.kind),
    receiptCount: read.receipts.length,
    // The kind the import decided (a lodge or a cruise is known only after the catalogue lookup), else what the page itself shows.
    holidayKind: holidayKind !== undefined ? holidayKind : holidayKindOf(overview),
  };
}

/** True when iSell says the booking is cancelled. */
export function isCancelledInIsell(overview: IsellOverview, read: IsellBookingRead): boolean {
  return /cancel/i.test(overview.bookingStatus) || /cancel/i.test(read.bookingStatus);
}
