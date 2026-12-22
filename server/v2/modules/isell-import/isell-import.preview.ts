import { normaliseHolidayTypeName } from "@shared/quote-form/holiday-kind";
import { ISELL_IMPORT_MESSAGES, type IsellImportProblemCode } from "@shared/isell-import/isell-import.contract";
import type { IsellPreviewExtraAccommodation, IsellPreviewFlightLeg, IsellPreviewForm, IsellPreviewFormKey, IsellPreviewUnresolved } from "@shared/isell-import/isell-import-preview.contract";
import { ISELL_PREVIEW_PAYMENTS_NOTE } from "@shared/isell-import/isell-import-preview.contract";
import { ISELL_OPERATOR_PICK_MESSAGE } from "@shared/isell-import/isell-operator-alias.contract";
import type { IsellOverview, IsellOverviewElement, IsellOverviewFlight } from "@shared/isell-import/isell-overview.contract";
import { ageOn, allFlights, HOLIDAY_TYPE_NAMES, holidayKindOf, mainElement, nightsFromFlights, splitFlights, stripLegalSuffix } from "./isell-import.mapping";
import { pendingId, type PendingCatalogueEntry } from "@shared/isell-import/isell-pending-catalogue.contract";
import { resortFieldFor, roomTypeKey, type HotelProposal, type ProposalSet } from "./isell-import.catalogue";
import { ISELL_OPERATOR_PICK_MESSAGE as PICK_ONCE } from "@shared/isell-import/isell-operator-alias.contract";
import type { IsellPreviewExtraRowSupplier } from "@shared/isell-import/isell-import-preview.contract";
import type { CatalogueLocation, ImportLookups } from "./isell-import.types";

// The pure heart of "Fill from iSell": what iSell shows -> the BOOKING FORM's own values, and what Travana could not match (the
// staff pick those). No I/O, nothing is written. Same money rules as the import: sales price = Total Cost, commission = Profit,
// discount and service charge 0. No passenger names, dates of birth or contact details leave this function.

const pounds = (pence: number): number => Math.round(pence) / 100;

const splitLocal = (value: string | null): { date: string; time: string } => {
  if (!value) return { date: "", time: "" };
  const [date, time] = value.split("T");
  return { date: date ?? "", time: (time ?? "").slice(0, 5) };
};

function legOf(f: IsellOverviewFlight, lookups: ImportLookups): IsellPreviewFlightLeg {
  const dep = splitLocal(f.departureDateTime);
  const arr = splitLocal(f.arrivalDateTime);
  return {
    departAirportId: (f.departureAirport && lookups.airportIds[f.departureAirport]) || "",
    departAirport: "",
    arriveAirportId: (f.arrivalAirport && lookups.airportIds[f.arrivalAirport]) || "",
    arriveAirport: "",
    departDate: dep.date,
    departTime: dep.time,
    arriveDate: arr.date,
    arriveTime: arr.time,
    flightNumber: f.flightNumber ?? "",
  };
}

/** Puts a proposal (an existing hotel the plain lookup missed, or a hotel to add on save) into the form fields it belongs to. */
function applyProposal(form: IsellPreviewForm, flag: Flag, p: HotelProposal, hotelName: string | null, resortText: string | null): void {
  form.accommodationId = p.kind === "existing" ? p.hotelId : pendingId(p.hotelToken);
  form.resort = resortFieldFor(p);
  form.destination = p.destinationId;
  form.country = p.countryId;
  if (p.kind === "pending") flag("accommodationId", "ACCOMMODATION_WILL_BE_ADDED", hotelName);
  if (p.byAi) {
    flag("destination", "LOCATION_CHOSEN_BY_AI", resortText);
    flag("country", "LOCATION_CHOSEN_BY_AI", null);
  }
}

/** The room type field value for iSell's text: the catalogue id, or a pending id (a new room type added on save). */
function roomTypeValue(name: string | null, proposals: ProposalSet | null): { value: string; pending: boolean } | null {
  if (!name) return null;
  const entry = proposals?.roomTypes[roomTypeKey(name)];
  if (!entry) return null;
  return "id" in entry ? { value: entry.id, pending: false } : { value: pendingId(entry.token), pending: true };
}

export interface PreviewMapping {
  extraRowSuppliers: IsellPreviewExtraRowSupplier[];
  /** Hotels and resorts that the booking save will add to the catalogue. */
  pendingCatalogue: PendingCatalogueEntry[];
  /** The main supplier as iSell shows it (not personal data); what a staff pick is remembered under. */
  isellSupplier: string | null;
  form: IsellPreviewForm;
  unresolved: IsellPreviewUnresolved[];
  notes: string[];
}

/** The resort text iSell shows for the hotel (used only for an exact catalogue match when the hotel itself is not matched). */
export function hotelResortText(overview: IsellOverview): string | null {
  const el = overview.elements.find((e) => e.kind !== "unknown" && e.hotelName);
  return el && el.kind !== "unknown" ? (el.resort?.trim() || null) : null;
}

type Flag = (field: IsellPreviewFormKey | "elements", code: IsellImportProblemCode, isellValue: string | null, message?: string) => void;

const dayOf = (iso: string | null | undefined): string => (iso ?? "").slice(0, 10);

const addDays = (day: string, n: number): string => new Date(Date.parse(`${day}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
const daysBetween = (from: string, to: string): number => Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);

/** A hotel stay's dates, completed: no Checkout means check-in + nights, no "Number of nights" means the days between the dates. */
export function stayOf(h: IsellOverviewElement): { checkIn: string; checkOut: string; nights: number } {
  const checkIn = dayOf(h.checkIn) || (h.fromDate ?? "");
  let checkOut = dayOf(h.checkOut);
  let nights = h.nights ?? null;
  if (nights === null && checkIn && checkOut) nights = daysBetween(checkIn, checkOut);
  if (checkOut === "" && checkIn && nights !== null) checkOut = addDays(checkIn, nights);
  return { checkIn, checkOut, nights: nights !== null && nights > 0 ? nights : 0 };
}
const timeOf = (iso: string | null | undefined): string => (iso && iso.length >= 16 ? iso.slice(11, 16) : "");

/**
 * The cruise part of the form (Cruise section) and the hotel stays around it. A hotel that checks out on or before the embarkation
 * day is the PRE-cruise stay, one that checks in on or after the disembarkation day the POST-cruise stay (the form's own hook manages
 * those two rows from preCruiseStay / postCruiseStay); any other hotel is an ordinary extra. Hotel rows have no price of their own:
 * the booking's price stays iSell's Total Cost.
 */
function fillCruise(form: IsellPreviewForm, flag: Flag, el: IsellOverviewElement, overview: IsellOverview, lookups: ImportLookups, noFlights: boolean, proposals: ProposalSet | null): IsellPreviewExtraRowSupplier[] {
  const c = el.cruise;
  if (!c) return [];
  form.cruiseTitle = c.name;
  if (lookups.cruiseLineName) form.cruiseLine = lookups.cruiseLineName;
  else flag("cruiseLine", "CRUISE_LINE_UNKNOWN", el.supplier ? stripLegalSuffix(el.supplier) : null);
  const ship = lookups.cruiseShipName ?? c.ship;
  if (ship) form.shipName = ship;
  if (c.embarkationDate) form.cruiseDate = c.embarkationDate;
  const cabin = [c.cabinType, c.cabinGrade ? `(grade ${c.cabinGrade})` : null].filter(Boolean).join(" ");
  if (cabin) form.cabinType = cabin;
  if (c.cabinNumber) form.cabinNumber = c.cabinNumber;
  if (c.embarkationPort) form.embarkation = c.embarkationPort;
  if (c.disembarkationPort) form.debarkation = c.disembarkationPort;
  form.cruiseOnly = noFlights;
  form.cruiseItinerary = c.itinerary.map((d) => ({ day: d.day, description: d.text, subDescription: "" }));

  const hotels = overview.elements.flatMap((e) => (e.kind !== "unknown" && e.kind !== "cruise" && e.hotelName ? [e] : []));
  let pre: number | null = null;
  let post: number | null = null;
  // Stays are only classified when the cruise's dates were read, and only a stay of at least one night is a managed pre / post row.
  hotels.forEach((h, i) => {
    const s = stayOf(h);
    if (s.nights <= 0) return;
    if (pre === null && c.embarkationDate && s.checkOut !== "" && s.checkOut <= c.embarkationDate) pre = i;
    else if (post === null && c.disembarkationDate && s.checkIn !== "" && s.checkIn >= c.disembarkationDate) post = i;
  });
  const rowOf = (h: (typeof hotels)[number], i: number, stay?: "pre" | "post"): IsellPreviewExtraAccommodation => {
    const match = lookups.hotelMatches?.[i];
    const proposal = match?.accommodationId ? undefined : proposals?.byKey[`row:${i}`];
    if (proposal) {
      flag("extraAccommodations", "ACCOMMODATION_WILL_BE_ADDED", h.hotelName);
      if (proposal.byAi) flag("extraAccommodations", "LOCATION_CHOSEN_BY_AI", h.resort);
    } else if (!match?.accommodationId) flag("extraAccommodations", "ACCOMMODATION_UNKNOWN", h.hotelName);
    if (h.boardBasis && !match?.boardBasisId) flag("extraAccommodations", "BOARD_BASIS_UNKNOWN", h.boardBasis);
    // The row's operator is resolved like the main one (remembered pick, then exact name); when unresolved the staff pick it once.
    if (!lookups.hotelOperatorIds?.[i] && h.supplier) flag("extraAccommodations", "TOUR_OPERATOR_UNKNOWN", stripLegalSuffix(h.supplier), PICK_ONCE);
    const rowRoom = roomTypeValue(h.roomType, proposals);
    if (rowRoom?.pending) flag("extraAccommodations", "ACCOMMODATION_WILL_BE_ADDED", h.roomType);
    return {
      bookingRef: h.supplierReference ?? "",
      tourOperatorId: lookups.hotelOperatorIds?.[i] ?? "",
      accommodationId: match?.accommodationId ?? (proposal ? (proposal.kind === "existing" ? proposal.hotelId : pendingId(proposal.hotelToken)) : ""),
      boardBasisId: match?.boardBasisId ?? "",
      roomType: rowRoom?.value ?? "",
      checkInDate: stayOf(h).checkIn,
      checkInTime: timeOf(h.checkIn),
      noOfNights: stayOf(h).nights,
      cost: 0,
      commission: 0,
      isIncludedInPackage: true,
      ...(stay ? { cruiseStay: stay } : {}),
    };
  };
  const rows: IsellPreviewExtraAccommodation[] = [];
  const order: number[] = [];
  hotels.forEach((h, i) => {
    if (i === pre || i === post) return;
    rows.push(rowOf(h, i));
    order.push(i);
  });
  if (pre !== null) {
    order.push(pre);
    rows.push(rowOf(hotels[pre], pre, "pre"));
    form.preCruiseStay = stayOf(hotels[pre]).nights;
  }
  if (post !== null) {
    order.push(post);
    rows.push(rowOf(hotels[post], post, "post"));
    form.postCruiseStay = stayOf(hotels[post]).nights;
  }
  if (rows.length > 0) form.extraAccommodations = rows;
  // What iSell calls each row's supplier, so an operator the staff pick on a row can be remembered after saving.
  return order.flatMap((hotelIndex, rowIndex) => {
    const supplier = hotels[hotelIndex].supplier?.replace(/\s+/g, " ").trim();
    return supplier ? [{ bookingRef: rows[rowIndex].bookingRef, checkInDate: rows[rowIndex].checkInDate, supplierText: supplier, operatorId: rows[rowIndex].tourOperatorId }] : [];
  });
}

export function buildPreviewForm(overview: IsellOverview, hayRef: string, lookups: ImportLookups, location: CatalogueLocation | null = null, proposals: ProposalSet | null = null): PreviewMapping {
  const unresolved: IsellPreviewUnresolved[] = [];
  const flag = (field: IsellPreviewFormKey | "elements", code: IsellImportProblemCode, isellValue: string | null, message: string = ISELL_IMPORT_MESSAGES[code]): void => {
    unresolved.push({ field, isellValue, problemCode: code, message });
  };
  const form: IsellPreviewForm = { haysRef: hayRef, travelDate: overview.departureDate, discount: 0, serviceCharge: 0 };

  // Parts of the booking Travana could not read, or that the AI read: shown for checking, never silently trusted.
  if (overview.elements.some((e) => e.kind === "unknown")) flag("elements", "ELEMENT_NOT_READ", null);
  if (overview.elements.some((e) => e.kind !== "unknown" && e.fromAi)) flag("elements", "ELEMENT_FROM_AI", null);

  // Holiday type (found by name, like the quote form does): a cruise, else a hotel that is a catalogue lodge, else the usual rules.
  // No lodge but the operator mostly sells hot tub breaks here: suggested (filled, and flagged for the staff to check).
  const kind = holidayKindOf(overview, lookups.lodge ?? null);
  // A suggestion only changes the holiday type (and asks for the lodge): everything else is filled for the kind the booking IS
  // (its flights, hotel, location and nights), and it is only offered for a booking with a hotel (package or hotel only).
  const suggested = !lookups.lodge && lookups.suggestHotTub === true && (kind === "package" || kind === "hotel-only");
  const hasReadCruise = overview.elements.some((e) => e.kind === "cruise");
  const isCruise = kind === "cruise" && hasReadCruise;
  const isLodge = kind === "hot-tub";
  const typeKind = suggested ? "hot-tub" : kind;
  // A cruise the parser could not read is still a cruise, but its type is not chosen for the staff: it is flagged instead.
  const typeId = typeKind && (kind !== "cruise" || hasReadCruise) ? lookups.holidayTypes.find((t) => normaliseHolidayTypeName(t.name) === HOLIDAY_TYPE_NAMES[typeKind])?.id : undefined;
  if (typeId) form.packageType = typeId;
  else flag("packageType", "HOLIDAY_TYPE_UNKNOWN", null);
  if (suggested && typeId) {
    flag("packageType", "HOLIDAY_TYPE_SUGGESTED", null);
    flag("lodgeId", "LODGE_UNKNOWN", mainElement(overview)?.hotelName ?? null);
  }

  // Operator and the operator's reference.
  const main = mainElement(overview);
  if (main) {
    const operatorName = main.supplier ? stripLegalSuffix(main.supplier) : null;
    if (lookups.operatorId) form.tourOperatorId = lookups.operatorId;
    else flag("tourOperatorId", "TOUR_OPERATOR_UNKNOWN", operatorName, ISELL_OPERATOR_PICK_MESSAGE);
    const supplierRef = (main.operatorReference ?? main.supplierReference ?? "").trim();
    if (supplierRef) form.supplierRef = supplierRef;
    else flag("supplierRef", "SUPPLIER_REF_MISSING", null);
  }

  // Party.
  const pax = overview.passengers;
  if (pax.length === 0) flag("passengersAdults", "PASSENGERS_MISSING", null);
  else {
    form.passengersAdults = pax.filter((p) => p.type === "adult").length;
    form.passengersChildren = pax.filter((p) => p.type === "child").length;
    form.passengersInfants = pax.filter((p) => p.type === "infant").length;
    let missingAge = false;
    form.childAges = pax
      .filter((p) => p.type === "child")
      .map((p) => {
        const age = ageOn(p.dateOfBirth, overview.departureDate);
        if (age === null) missingAge = true;
        return age ?? 0;
      });
    if (missingAge) flag("childAges", "CHILD_AGE_MISSING", null);
  }

  // Money (pounds, the form's unit).
  const { totalCost, profit } = overview.financials;
  if (totalCost === null || totalCost < 0 || profit === null) flag("price", "MONEY_MISSING", null);
  else {
    form.price = pounds(totalCost);
    form.commission = pounds(profit);
  }

  // Hotel, lodge or cruise.
  const flights = allFlights(overview);
  // A lodge has no flights; a cruise keeps any it has.
  const split = isLodge ? { outbound: [], inbound: [] } : splitFlights(flights);
  const hotelEl = overview.elements.find((e) => e.kind !== "unknown" && e.kind !== "cruise" && e.hotelName);
  const hotel = hotelEl && hotelEl.kind !== "unknown" ? hotelEl : null;
  const cruiseEl = overview.elements.find((e) => e.kind === "cruise");
  const cruiseData = cruiseEl && cruiseEl.kind !== "unknown" ? cruiseEl : null;
  if (hotel && isLodge) {
    // Hot tub break: the catalogue lodge (and its park), never a hotel. Several that fit, or none: the staff pick.
    if (lookups.lodge?.state === "matched") {
      form.lodgeId = lookups.lodge.lodgeId;
      if (lookups.lodge.parkId) form.parkId = lookups.lodge.parkId;
    } else flag("lodgeId", "LODGE_UNKNOWN", hotel.hotelName);
    const checkIn = hotel.checkIn?.slice(0, 10) ?? hotel.fromDate;
    if (checkIn) form.checkInDate = checkIn;
  } else if (hotel && kind !== "cruise") {
    const proposal = proposals?.byKey.primary;
    if (lookups.accommodationId) form.accommodationId = lookups.accommodationId;
    else if (proposal) applyProposal(form, flag, proposal, hotel.hotelName, hotel.resort);
    else flag("accommodationId", "ACCOMMODATION_UNKNOWN", hotel.hotelName);
    if (hotel.boardBasis) {
      if (lookups.boardBasisId) form.boardBasisId = lookups.boardBasisId;
      else flag("boardBasisId", "BOARD_BASIS_UNKNOWN", hotel.boardBasis);
    }
    // The room type is a catalogue list: iSell's text is matched to it, or proposed as a new entry (added when the booking is saved).
    const room = roomTypeValue(hotel.roomType, proposals);
    if (room) {
      form.roomType = room.value;
      if (room.pending) flag("roomType", "ACCOMMODATION_WILL_BE_ADDED", hotel.roomType);
    }
    if (hotel.fromDate) form.checkInDate = hotel.fromDate;
    // Country > Destination > Resort of the matched hotel (or of the one exactly matching resort): only what the catalogue has.
    if (location?.countryId && !proposal) form.country = location.countryId;
    if (location?.destinationId && !proposal) form.destination = location.destinationId;
    if (location?.resortId && !proposal) form.resort = location.resortId;
  }
  let extraRowSuppliers: IsellPreviewExtraRowSupplier[] = [];
  if (cruiseData?.cruise) extraRowSuppliers = fillCruise(form, flag, cruiseData, overview, lookups, flights.length === 0, proposals);
  // A cruise's nights are its own (never a hotel's); a lodge or hotel booking uses the hotel's.
  const nights = kind === "cruise" ? (cruiseData?.cruise?.nights ?? 0) : (hotel ? stayOf(hotel).nights || (hotel.nights ?? 0) : 0) || nightsFromFlights(split.outbound, split.inbound);
  if (nights > 0) form.nights = nights;

  // Flights: the way out and the way back, the first leg in the main fields and the rest as connecting legs.
  const flagAirports = (leg: IsellOverviewFlight, depField: IsellPreviewFormKey, arrField: IsellPreviewFormKey): void => {
    if (leg.departureAirport && !lookups.airportIds[leg.departureAirport]) flag(depField, "AIRPORT_UNKNOWN", leg.departureAirport);
    if (leg.arrivalAirport && !lookups.airportIds[leg.arrivalAirport]) flag(arrField, "AIRPORT_UNKNOWN", leg.arrivalAirport);
  };
  const [out, ...outMore] = split.outbound;
  if (out) {
    const l = legOf(out, lookups);
    Object.assign(form, {
      outboundDepartAirportId: l.departAirportId,
      outboundArriveAirportId: l.arriveAirportId,
      outboundDepartDate: l.departDate,
      outboundDepartTime: l.departTime,
      outboundArriveDate: l.arriveDate,
      outboundArriveTime: l.arriveTime,
      outboundFlightNumber: l.flightNumber,
    });
    flagAirports(out, "outboundDepartAirportId", "outboundArriveAirportId");
    if (outMore.length > 0) {
      form.outboundConnectingLegs = outMore.map((f) => legOf(f, lookups));
      for (const f of outMore) flagAirports(f, "outboundConnectingLegs", "outboundConnectingLegs");
    }
  }
  const [back, ...backMore] = split.inbound;
  if (back) {
    const l = legOf(back, lookups);
    Object.assign(form, {
      inboundDepartAirportId: l.departAirportId,
      inboundArriveAirportId: l.arriveAirportId,
      inboundDepartDate: l.departDate,
      inboundDepartTime: l.departTime,
      inboundArriveDate: l.arriveDate,
      inboundArriveTime: l.arriveTime,
      inboundFlightNumber: l.flightNumber,
    });
    flagAirports(back, "inboundDepartAirportId", "inboundArriveAirportId");
    if (backMore.length > 0) {
      form.inboundConnectingLegs = backMore.map((f) => legOf(f, lookups));
      for (const f of backMore) flagAirports(f, "inboundConnectingLegs", "inboundConnectingLegs");
    }
  }
  // Transfers iSell shows as included become Extras > Transfers rows (included in the package, no extra cost).
  const transfers = overview.elements.flatMap((e) => {
    if (e.kind === "unknown") return [];
    if (e.kind === "transfer") return [{ bookingRef: e.supplierReference ?? "", note: (e.description || e.title || "Transfer").slice(0, 200), isIncludedInPackage: true as const }];
    if (e.transfersIncluded === true) return [{ bookingRef: "", note: "Transfers included in the iSell booking", isIncludedInPackage: true as const }];
    return [];
  });
  if (transfers.length > 0) form.transfers = transfers;

  return { extraRowSuppliers, pendingCatalogue: proposals?.pending ?? [], isellSupplier: main?.supplier?.replace(/\s+/g, " ").trim() || null, form, unresolved, notes: [ISELL_PREVIEW_PAYMENTS_NOTE] };
}
