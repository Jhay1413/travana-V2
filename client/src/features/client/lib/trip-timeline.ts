/**
 * Pure data behind "The trip, start to finish". This ports the ordering and
 * branching rules of QuoteSummaryTimeline (hot-tub lodge stays, cruises that
 * skip the transfer, sort keys, inbound fall-backs) into plain objects so the
 * new card can restyle them and the rules can be unit tested.
 */
import type { QuoteDisplay } from "@/features/quote/components/quote-types";
import { formatTime24, formatTimelineDate } from "@/features/quote/components/quote-types";
import { isNoneValue } from "@/lib/none-value";
import { formatQuotePassengers } from "@/features/client/components/holiday-fields";
import { legHasData, type FlightLeg } from "./flight-legs";
import { holidayKind } from "./holiday-kind";
import { checkInIso, checkOutIso, hotelLocation, nightsText } from "./holiday-variant";
import { dateWithTime, formatLongDate } from "./stay-dates";
import { buildTripExtras } from "./trip-extras";
import { buildSortKey, byKey, mergeTripItems } from "./trip-sort";
import type { TripStop } from "./trip-types";

export type { TripIcon, TripStop, TripTone } from "./trip-types";
export { buildTripExtras, mergeTripItems };

type Leg = FlightLeg;

function flightLines(leg: Leg): string[] {
  const lines: string[] = [];
  if (leg.departDate) lines.push(formatTimelineDate(leg.departDate));
  const ref = [leg.carrier, leg.flightNo].filter(Boolean).join(" ");
  if (ref) lines.push(ref);
  return lines;
}

function flightRoute(leg: Leg): { depart: string; arrive: string } | undefined {
  const depart = formatTime24(leg.departTime);
  const arrive = formatTime24(leg.arriveTime);
  return depart || arrive ? { depart, arrive } : undefined;
}

/** Structured from/to + times for the two-row flight layout. */
function flightEnds(from: string, to: string, leg: Leg) {
  return { from, to, departTime: formatTime24(leg.departTime), arriveTime: formatTime24(leg.arriveTime) };
}

function landsNextDay(leg: Leg): boolean {
  return Boolean(leg.departDate && leg.arriveDate && leg.arriveDate > leg.departDate);
}

function place(q: QuoteDisplay): string {
  return [q.resortName, q.countryName].filter(Boolean).join(", ") || q.destinationName;
}

function lodgeStops(q: QuoteDisplay): TripStop[] {
  const stops: TripStop[] = [];
  const checkIn = q.checkInDate || q.travelDate;
  const checkInLines = [formatTimelineDate(checkIn)];
  if (q.nights > 0) checkInLines.push(`${q.nights} nights`);
  if (q.pets > 0) checkInLines.push(`${q.pets} pet${q.pets !== 1 ? "s" : ""}`);
  stops.push({
    id: "lodge-checkin",
    kind: "lodge-checkin",
    tone: "lodge",
    icon: "paw",
    label: "Lodge check-in",
    title: q.lodge?.type || "Lodge",
    lines: checkInLines,
    pills: [],
    sortKey: buildSortKey(checkIn, "3", "14:00"),
  });
  if (q.accommodation.property) {
    stops.push({
      id: "lodge-arrival",
      kind: "lodge-arrival",
      tone: "hotel",
      icon: "hotel",
      label: "Lodge arrival",
      title: q.accommodation.property,
      lines: [place(q)].filter(Boolean),
      pills: [],
      sortKey: buildSortKey(checkIn, "3", "15:00"),
    });
  }
  const checkout = q.returnDate || q.travelDate;
  stops.push({
    id: "lodge-checkout",
    kind: "lodge-checkout",
    tone: "return",
    icon: "paw",
    label: "Lodge checkout",
    title: formatTimelineDate(checkout),
    lines: [],
    pills: [],
    sortKey: buildSortKey(checkout, "4", "10:00"),
  });
  return stops;
}

function connectingStops(q: QuoteDisplay, legs: Leg[], direction: "out" | "in", firstNumber: number): TripStop[] {
  const inbound = direction === "in";
  const base = inbound ? q.flights.inbound : q.flights.outbound;
  const fallbackDate = inbound ? base.departDate || q.returnDate : base.departDate;
  return legs.map((leg, i) => ({
    id: `${inbound ? "inbound" : "outbound"}-connecting-${i}`,
    kind: inbound ? "inbound-connecting" : "outbound-connecting",
    tone: inbound ? "return" : "out",
    icon: inbound ? "plane-return" : "plane",
    label: `Connecting flight ${firstNumber + i}`,
    title: `${leg.from} → ${leg.to}`,
    lines: flightLines(leg),
    pills: [],
    route: flightRoute(leg),
    ...flightEnds(leg.from, leg.to, leg),
    landsNextDay: inbound && landsNextDay(leg) ? true : undefined,
    sortKey: buildSortKey(leg.departDate || fallbackDate, inbound ? "5" : "1", leg.departTime),
  }));
}

function standardStops(q: QuoteDisplay): TripStop[] {
  const stops: TripStop[] = [];
  const isCruise = q.packageType?.toLowerCase().includes("cruise");
  const ob = q.flights.outbound;
  const ib = q.flights.inbound;
  const hasOutboundPrimary = Boolean(ob.from || ob.to || ob.departDate || ob.flightNo);
  const outboundConnecting = q.flights.outboundConnecting.filter(legHasData);
  const outboundLegCount = (hasOutboundPrimary ? 1 : 0) + outboundConnecting.length;

  if (hasOutboundPrimary) {
    stops.push({
      id: "outbound",
      kind: "outbound",
      tone: "out",
      icon: "plane",
      label: "Outbound flight",
      title: `${ob.from} → ${ob.to}`,
      lines: flightLines(ob),
      pills: [],
      route: flightRoute(ob),
      ...flightEnds(ob.from, ob.to, ob),
      sortKey: buildSortKey(ob.departDate, "0", ob.departTime),
    });
  }
  stops.push(...connectingStops(q, outboundConnecting, "out", (hasOutboundPrimary ? 1 : 0) + 1));

  if (q.transferType && !isNoneValue(q.transferType) && !isCruise) {
    const date = q.checkInDate || q.travelDate || ob.departDate;
    stops.push({
      id: "transfer",
      kind: "transfer",
      tone: "transfer",
      icon: "bus",
      label: "Transfer",
      title: q.transferType,
      lines: [`${ob.to || "Airport"} → ${q.accommodation.property || q.destinationName}`],
      pills: [],
      sortKey: buildSortKey(date, "2", q.checkInTime || "14:00"),
    });
  }

  if (isCruise && q.cruise) {
    const cruiseDate = q.cruise.cruiseDate || q.travelDate;
    stops.push({
      id: "cruise-embarkation",
      kind: "cruise-embarkation",
      tone: "cruise",
      icon: "anchor",
      label: "Cruise embarkation",
      title: q.cruise.ship || q.cruise.cruiseLine,
      lines: [formatTimelineDate(cruiseDate), q.cruise.cruiseName].filter(Boolean),
      pills: [q.cruise.cabinType].filter(Boolean),
      sortKey: buildSortKey(cruiseDate, "3", "00:00"),
    });
  }

  if (q.accommodation.property) {
    const checkIn = q.checkInDate || q.travelDate;
    const time = q.checkInTime || "14:00";
    const lines = [`${formatTimelineDate(checkIn)} at ${formatTime24(time)}`, place(q)].filter(Boolean);
    if (q.nights > 0) lines.push(`${q.nights} nights`);
    stops.push({
      id: "hotel",
      kind: "hotel",
      tone: "hotel",
      icon: "hotel",
      label: q.nights > 0 ? `Hotel check-in, ${q.nights} nights` : "Hotel check-in",
      title: q.accommodation.property,
      lines,
      pills: [q.accommodation.roomType, q.accommodation.board].filter(Boolean),
      sortKey: buildSortKey(checkIn, "3", time),
    });
  }

  q.extraAccommodations.forEach((a, i) => {
    if (!a.property && !a.checkInDate) return;
    const date = a.checkInDate || q.checkInDate || q.travelDate;
    const lines: string[] = [];
    if (a.checkInDate) lines.push(formatTimelineDate(a.checkInDate));
    if (a.noOfNights != null) lines.push(`${a.noOfNights} night${a.noOfNights !== 1 ? "s" : ""}`);
    if (a.tourOperatorName) lines.push(a.tourOperatorName);
    stops.push({
      id: `hotel-extra-${i}`,
      kind: "hotel-extra",
      tone: "hotel",
      icon: "hotel",
      label: "Hotel check-in",
      title: a.property,
      lines,
      pills: [a.roomType, a.board].filter(Boolean),
      sortKey: buildSortKey(date, "3", "14:00"),
    });
  });

  const hasInboundPrimary = Boolean(ib.from || ib.to || ib.departDate || q.returnDate);
  if (hasInboundPrimary) {
    const date = ib.departDate || q.returnDate;
    stops.push({
      id: "inbound",
      kind: "inbound",
      tone: "return",
      icon: "plane-return",
      label: "Return flight",
      title: `${ib.from || ob.to || ""} → ${ib.to || ob.from || ""}`,
      lines: [formatTimelineDate(date), [ib.carrier, ib.flightNo].filter(Boolean).join(" ")].filter(Boolean),
      pills: [],
      route: flightRoute(ib),
      ...flightEnds(ib.from || ob.to || "", ib.to || ob.from || "", ib),
      landsNextDay: landsNextDay(ib) ? true : undefined,
      sortKey: buildSortKey(date, "4", ib.departTime),
    });
  }
  const inboundConnecting = q.flights.inboundConnecting.filter(legHasData);
  stops.push(...connectingStops(q, inboundConnecting, "in", outboundLegCount + (hasInboundPrimary ? 1 : 0) + 1));

  if (q.flightMeals === "Yes" || q.preBookedSeats) {
    stops.push({
      id: "flight-extras",
      kind: "flight-extras",
      tone: "out",
      icon: "plane",
      label: "Flight extras",
      title: "Meals and seats",
      lines: [`Flight meals: ${q.flightMeals === "Yes" ? "Yes" : "No"}`, `Pre-booked seats: ${q.preBookedSeats || "No"}`],
      pills: [],
      sortKey: "9999-12-31#9#23:59",
    });
  }
  return stops;
}

const FLIGHT_STOP_KINDS = new Set(["outbound", "outbound-connecting", "inbound", "inbound-connecting"]);

/** Flight stops that come from real flight data (a return date alone does not make a return flight), plus the meals/seats note. */
function flightOnlyStops(q: QuoteDisplay, all: TripStop[]): TripStop[] {
  const realInbound = legHasData(q.flights.inbound);
  const flights = all.filter((s) => FLIGHT_STOP_KINDS.has(s.kind) && (s.kind !== "inbound" || realInbound));
  const extras = flights.length > 0 ? all.filter((s) => s.kind === "flight-extras") : [];
  return [...flights, ...extras];
}

/** Hotel check-in, "Your stay, N nights" and check-out for a Hotel Only quote. Empty when no hotel details exist yet. */
function stayStops(q: QuoteDisplay): TripStop[] {
  const checkIn = checkInIso(q);
  const checkOut = checkOutIso(q);
  if (!q.accommodation.property && !checkIn && !(q.nights > 0)) return [];
  const time = formatTime24(q.checkInTime);
  const inKey = buildSortKey(checkIn, "3", q.checkInTime || "14:00");
  const pax = formatQuotePassengers(q);
  const stops: TripStop[] = [
    {
      id: "stay-checkin",
      kind: "stay-checkin",
      tone: "hotel",
      icon: "bed",
      label: "Hotel check-in",
      title: q.accommodation.property || "Hotel",
      lines: [dateWithTime(checkIn, time, ", from "), hotelLocation(q)].filter(Boolean),
      pills: [q.accommodation.roomType, q.accommodation.board].filter(Boolean),
      sortKey: inKey,
    },
    {
      id: "stay-nights",
      kind: "stay-nights",
      tone: "stay",
      icon: "moon",
      label: q.nights > 0 ? `Your stay, ${nightsText(q.nights)}` : "Your stay",
      title: [pax, "Hotel"].filter(Boolean).join(" · "),
      lines: [],
      pills: [],
      // Just after the check-in stop, before anything later that day.
      sortKey: `${inKey}~`,
    },
  ];
  if (checkOut) {
    stops.push({
      id: "stay-checkout",
      kind: "stay-checkout",
      tone: "return",
      icon: "log-out",
      label: "Hotel check-out",
      title: formatLongDate(checkOut),
      lines: [],
      pills: [],
      sortKey: buildSortKey(checkOut, "4", "10:00"),
    });
  }
  return stops;
}

/** Stops for the Hotel Only / Flight Only pages. Flights and extra hotels keep their normal stops. */
function singleComponentStops(q: QuoteDisplay, kind: "hotel-only" | "flight-only"): TripStop[] {
  const all = standardStops(q);
  const flights = flightOnlyStops(q, all);
  const extraHotels = all.filter((s) => s.kind === "hotel-extra");
  if (kind === "hotel-only") return [...stayStops(q), ...flights, ...extraHotels];
  return [...flights, ...all.filter((s) => s.kind === "hotel"), ...extraHotels];
}

/** The ordered itinerary stops for a quote or booking. Empty when nothing has been added. */
export function buildTripStops(q: QuoteDisplay): TripStop[] {
  const kind = holidayKind(q.packageType);
  if (kind === "hotel-only" || kind === "flight-only") {
    return singleComponentStops(q, kind).sort((a, b) => byKey(a.sortKey, b.sortKey));
  }
  const isHotTub = q.packageType?.toLowerCase().includes("hot tub");
  const stops = isHotTub ? lodgeStops(q) : standardStops(q);
  return stops.sort((a, b) => byKey(a.sortKey, b.sortKey));
}
