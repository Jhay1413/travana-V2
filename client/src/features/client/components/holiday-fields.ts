// Pure builders for the "holiday details" field rows shown on a quote, booking
// or enquiry. Icons are referenced by string key so this module stays free of
// React/lucide and can be unit tested in node; holiday-field-icons.ts maps the
// keys to lucide components.
import { currency, formatTime24, formatUKDate, formatLeadSource, type QuoteDisplay } from "@/features/quote/components/quote-types";
import { isNoneValue } from "@/lib/none-value";
import type { EnquiryTable } from "@/features/quote/types";
import { hasInboundFlight } from "@/features/client/lib/flight-legs";
import { holidayKind } from "@/features/client/lib/holiday-kind";
import { checkInIso, checkOutIso, flightOnlyPlace, nightsText } from "@/features/client/lib/holiday-variant";
import { formatLongDate } from "@/features/client/lib/stay-dates";

export type FieldIconKey =
  | "calendar-days"
  | "hotel"
  | "bed-double"
  | "utensils"
  | "bus"
  | "plane-takeoff"
  | "globe"
  | "users"
  | "moon-star"
  | "square-arrow-right"
  | "package-plus"
  | "calendar-range"
  | "anchor"
  | "map-pin"
  | "ship"
  | "dog"
  | "star"
  | "badge-pound-sterling"
  | "user-round"
  | "tag"
  | "coffee"
  | "key-round"
  | "clock"
  | "log-out";

export interface FieldRowSpec {
  key: string;
  icon: FieldIconKey;
  label: string;
  value: string | null;
}

export function formatBudgetType(budgetType?: string | null): string {
  if (!budgetType) return "";
  return budgetType === "PER_PERSON" ? "pp" : ` ${budgetType.toLowerCase()}`;
}

/** Ages worth showing: drops null/undefined, and drops everything when all are 0 (0 is the stored default for "unknown"). */
function visibleChildAges(ages: Array<number | null | undefined> | undefined, children: number): number[] {
  const real = (ages ?? []).slice(0, children).filter((a): a is number => typeof a === "number");
  return real.some((a) => a > 0) ? real : [];
}

/** The hero shows the transfer as a pill only when one is actually set ("None" and blank hide it). */
/** Hero pill text for the transfer type: the real type, or "No Transfers" for blank / "None". */
export function transferPillLabel(transferType: string | null | undefined): string {
  const text = transferType?.trim() ?? "";
  return text && !isNoneValue(text) ? text : "No Transfers";
}

export function formatQuotePassengers(quote: QuoteDisplay, opts: { withAges?: boolean } = {}): string | null {
  const adults = quote.passengers?.adults ?? 0;
  const children = quote.passengers?.children ?? 0;
  const infants = quote.passengersInfants ?? 0;
  if (!adults && !children && !infants) return null;
  const parts = [`${adults} Adult${adults === 1 ? "" : "s"}`];
  if (children) {
    const ages = opts.withAges ? visibleChildAges(quote.passengers?.childAges, children) : [];
    parts.push(`${children} Child${children === 1 ? "" : "ren"}${ages.length ? ` (${ages.join(", ")})` : ""}`);
  }
  if (infants) parts.push(`${infants} Infant${infants === 1 ? "" : "s"}`);
  return parts.join(", ");
}

/** Hotel Only: exactly these ten facts, in this order (all in `left` so factRows keeps the order). A missing value drops its row. */
function hotelOnlyFields(item: QuoteDisplay, starRating: number | null): FieldRowSpec[] {
  const time = formatTime24(item.checkInTime);
  return [
    { key: "hotel-name", icon: "bed-double", label: "Hotel name", value: item.accommodation?.property || null },
    { key: "destination", icon: "map-pin", label: "Destination", value: item.destinationName || null },
    { key: "star-rating", icon: "star", label: "Star rating", value: starRating ? `${starRating} star` : null },
    { key: "board-type", icon: "coffee", label: "Board type", value: item.accommodation?.board || null },
    { key: "room-type", icon: "key-round", label: "Room type", value: item.accommodation?.roomType || null },
    { key: "check-in-date", icon: "calendar-days", label: "Check-in date", value: formatLongDate(checkInIso(item)) || null },
    { key: "check-in-time", icon: "clock", label: "Check-in time", value: time || null },
    { key: "check-out-date", icon: "log-out", label: "Check-out date", value: formatLongDate(checkOutIso(item)) || null },
    { key: "nights", icon: "moon-star", label: "Nights", value: item.nights > 0 ? nightsText(item.nights) : null },
    { key: "passengers", icon: "users", label: "Passengers", value: formatQuotePassengers(item, { withAges: true }) },
  ];
}

/** Flight Only: outbound facts, then the return facts (left out for a one-way), then passengers. */
function flightOnlyFields(item: QuoteDisplay): FieldRowSpec[] {
  const out = item.flights.outbound;
  const back = item.flights.inbound;
  const rows: FieldRowSpec[] = [
    { key: "departure-airport", icon: "plane-takeoff", label: "Departure airport", value: out.from || null },
    { key: "arrival-airport", icon: "map-pin", label: "Arrival airport", value: out.to || null },
    { key: "destination", icon: "globe", label: "Destination", value: flightOnlyPlace(item).destination || null },
    { key: "outbound-date", icon: "calendar-days", label: "Outbound date", value: formatLongDate(out.departDate) || null },
    { key: "outbound-time", icon: "clock", label: "Outbound time", value: formatTime24(out.departTime) || null },
    { key: "flight-number", icon: "tag", label: "Flight number", value: out.flightNo || null },
  ];
  if (hasInboundFlight(item)) {
    rows.push(
      { key: "return-date", icon: "calendar-days", label: "Return date", value: formatLongDate(back.departDate) || null },
      { key: "return-time", icon: "clock", label: "Return time", value: formatTime24(back.departTime) || null },
      { key: "return-flight-number", icon: "tag", label: "Return flight number", value: back.flightNo || null },
    );
  }
  rows.push({ key: "passengers", icon: "users", label: "Passengers", value: formatQuotePassengers(item, { withAges: true }) });
  return rows;
}

// Same field set for quotes and bookings — both share the QuoteDisplay shape
// produced by transformQuoteData. `starRating` (primary hotel, not part of QuoteDisplay) is only used by Hotel Only.
export function buildQuoteLikeFields(item: QuoteDisplay, starRating: number | null = null): { left: FieldRowSpec[]; right: FieldRowSpec[] } {
  const kind = holidayKind(item.packageType);
  if (kind === "hotel-only") return { left: hotelOnlyFields(item, starRating), right: [] };
  if (kind === "flight-only") return { left: flightOnlyFields(item), right: [] };
  const holidayType = item.packageType?.toLowerCase() ?? "";
  if (!holidayType.includes("hot tub") && !holidayType.includes("cruise")) {
    // Package holidays show exactly these eight facts, in this order (all in `left` so
    // factRows keeps the order instead of interleaving two lists).
    return {
      left: [
        { key: "travel-date", icon: "calendar-days", label: "Travel Date", value: item.travelDate ? formatUKDate(item.travelDate) : null },
        { key: "departure-airport", icon: "plane-takeoff", label: "Departure Airport", value: item.flights?.outbound?.from || null },
        { key: "hotel", icon: "hotel", label: "Hotel", value: item.accommodation?.property || null },
        { key: "board-basis", icon: "utensils", label: "Board Basis", value: item.accommodation?.board || null },
        { key: "room-type", icon: "bed-double", label: "Room Type", value: item.accommodation?.roomType || null },
        { key: "no-nights", icon: "moon-star", label: "No. Nights", value: item.nights != null ? `${item.nights} night${item.nights === 1 ? "" : "s"}` : null },
        { key: "no-passengers", icon: "users", label: "No. Passengers", value: formatQuotePassengers(item, { withAges: true }) },
        { key: "transfer-type", icon: "bus", label: "Transfer Type", value: item.transferType || "Private Transfer" },
      ],
      right: [],
    };
  }
  return {
    // Icons are lucide marks, referenced by key (see holiday-field-icons.ts).
    left: [
      { key: "travel-date", icon: "calendar-days", label: "Travel Date", value: item.travelDate ? formatUKDate(item.travelDate) : null },
      { key: "hotel", icon: "hotel", label: "Hotel", value: item.accommodation?.property || null },
      { key: "room-type", icon: "bed-double", label: "Room Type", value: item.accommodation?.roomType || null },
      { key: "board-basis", icon: "utensils", label: "Board Basis", value: item.accommodation?.board || null },
      { key: "transfer-type", icon: "bus", label: "Transfer Type", value: item.transferType || "Private Transfer" },
    ],
    right: [
      { key: "departure-airport", icon: "plane-takeoff", label: "Departure Airport", value: item.flights?.outbound?.from || null },
      { key: "tour-operator", icon: "globe", label: "Tour Operator", value: item.commissions?.tourOperator || null },
      { key: "no-passengers", icon: "users", label: "No. Passengers", value: formatQuotePassengers(item, { withAges: true }) },
      { key: "no-nights", icon: "moon-star", label: "No. Nights", value: item.nights != null ? `${item.nights} night${item.nights === 1 ? "" : "s"}` : null },
      { key: "lead-source", icon: "square-arrow-right", label: "Lead Source", value: item.leadSource ? formatLeadSource(item.leadSource) : null },
    ],
  };
}

// The enquiry endpoint returns joined names under per-relation keys
// (destination_name, resort_name, ...) rather than a shared `name`.
export function joinNames(items: ReadonlyArray<string | null | undefined> | undefined): string | null {
  const names = (items ?? []).filter((n): n is string => !!n);
  return names.length ? names.join(", ") : null;
}

export function buildEnquiryFields(enquiry: EnquiryTable, agentName: string | null): { left: FieldRowSpec[]; right: FieldRowSpec[] } {
  const holidayType = enquiry.holiday_type_name?.toLowerCase() ?? "";
  const isHotTub = holidayType.includes("hot tub");
  const isCruise = holidayType.includes("cruise");
  const kind = holidayKind(enquiry.holiday_type_name);
  // Departure airport is a flight fact; board, minimum stars and resort are hotel facts.
  const isFlightOnly = kind === "flight-only";
  const showAirport = !isHotTub && !isCruise && kind !== "hotel-only";
  const showHotelFacts = !isHotTub && !isCruise && !isFlightOnly;

  const destinationNames = joinNames(enquiry.destinations?.map((d) => d.destination_name ?? d.name));
  const resortNames = joinNames(enquiry.resorts?.map((r) => r.resort_name ?? r.name));
  const airportNames = joinNames(enquiry.airports?.map((a) => a.airport_name ?? a.name));
  const boardBasisNames = joinNames(enquiry.boardBases?.map((b) => b.board_basis_name ?? b.name));
  const portNames = joinNames(enquiry.ports?.map((p) => p.port_name ?? p.name));
  const cruiseLineNames = joinNames(enquiry.cruiseLines?.map((c) => c.cruise_line_name ?? c.name));
  const cruiseDestinationNames = joinNames(enquiry.cruiseDestinations?.map((c) => c.cruise_destination_name ?? c.name));

  const passengerParts: string[] = [];
  if (enquiry.adults) passengerParts.push(`${enquiry.adults} Adult${enquiry.adults === 1 ? "" : "s"}`);
  if (enquiry.children) passengerParts.push(`${enquiry.children} Child${enquiry.children === 1 ? "" : "ren"}`);
  if (enquiry.infants) passengerParts.push(`${enquiry.infants} Infant${enquiry.infants === 1 ? "" : "s"}`);

  const nights =
    Array.isArray(enquiry.flexible_nights) && enquiry.flexible_nights.length > 0
      ? `${enquiry.flexible_nights.join(", ")} nights`
      : enquiry.no_of_nights
        ? `${enquiry.no_of_nights} night${enquiry.no_of_nights === 1 ? "" : "s"}`
        : null;
  const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

  return {
    left: [
      { key: "holiday-type", icon: "package-plus", label: "Holiday Type", value: enquiry.holiday_type_name || null },
      { key: "travel-date", icon: "calendar-days", label: isCruise ? "Cruise Date" : "Travel Date", value: enquiry.travel_date ? formatUKDate(enquiry.travel_date) : null },
      { key: "flexibility", icon: "calendar-range", label: "Flexibility", value: enquiry.flexibility_date || enquiry.flexible_date || null },
      { key: "no-nights", icon: "moon-star", label: "No. Nights", value: nights },
      { key: "departure-airport", icon: "plane-takeoff", label: "Departure Airport", value: showAirport ? airportNames : null },
      { key: "departure-port", icon: "anchor", label: "Departure Port", value: isCruise ? portNames : null },
      { key: "destination", icon: "map-pin", label: "Destination", value: isCruise ? null : destinationNames },
      { key: "cruise-destinations", icon: "globe", label: "Cruise Destinations", value: isCruise ? (cruiseDestinationNames ?? destinationNames) : null },
      { key: "resort", icon: "hotel", label: "Resort", value: isCruise || isFlightOnly ? null : resortNames },
      { key: "weekend-lodge", icon: "hotel", label: "Weekend Lodge", value: isHotTub ? enquiry.weekend_lodge || null : null },
      { key: "cruise-line", icon: "ship", label: "Cruise Line", value: isCruise ? cruiseLineNames : null },
    ],
    right: [
      { key: "no-guests", icon: "users", label: "Guests", value: isHotTub && enquiry.no_of_guests ? plural(enquiry.no_of_guests, "guest") : null },
      { key: "no-passengers", icon: "users", label: "No. Passengers", value: isHotTub ? null : passengerParts.length ? passengerParts.join(", ") : null },
      { key: "pets", icon: "dog", label: "Pets", value: isHotTub && enquiry.no_of_pets != null ? plural(enquiry.no_of_pets, "pet") : null },
      { key: "cabin-type", icon: "bed-double", label: "Cabin Type", value: isCruise ? enquiry.cabin_type || null : null },
      { key: "pre-cruise", icon: "moon-star", label: "Pre-Cruise Stay", value: isCruise && enquiry.pre_cruise_stay != null ? plural(enquiry.pre_cruise_stay, "night") : null },
      { key: "post-cruise", icon: "moon-star", label: "Post-Cruise Stay", value: isCruise && enquiry.post_cruise_stay != null ? plural(enquiry.post_cruise_stay, "night") : null },
      { key: "board-basis", icon: "utensils", label: "Board Basis", value: showHotelFacts ? boardBasisNames : null },
      { key: "star-rating", icon: "star", label: "Min Star Rating", value: showHotelFacts ? enquiry.accom_min_star_rating || null : null },
      { key: "budget", icon: "badge-pound-sterling", label: "Budget", value: enquiry.budget ? `${currency.format(parseFloat(enquiry.budget))}${formatBudgetType(enquiry.budget_type)}` : null },
      { key: "assigned-agent", icon: "user-round", label: "Assigned Agent", value: agentName },
      { key: "status", icon: "tag", label: "Status", value: enquiry.status ?? null },
    ],
  };
}
