import type { PortalBookingExtra } from "@shared/portal-bookings";
import type { PortalQuoteDetail, PortalQuoteDetailFlight } from "@shared/portal-quotes";
import { AFTER_ITINERARY, BEFORE_FLIGHT, clockOrEmpty, transferSection } from "@/lib/itinerary-rank";
import { formatClock, formatDay } from "./quote-format";

export type JourneyKind = "flight-out" | "flight-in" | "flight" | "transfer" | "hotel" | "cruise" | "car-hire" | "tickets" | "lounge" | "parking" | "extra";

export interface JourneyFlight {
  from: string;
  to: string;
  dep: string;
  arr: string;
  /** The flight lands on a later calendar day than it left. */
  nextDay: boolean;
}

export interface JourneyItem {
  /** Stable React key. */
  key: string;
  kind: JourneyKind;
  kicker: string;
  title: string;
  /** Lines of plain detail under the title. */
  detail: string[];
  flight?: JourneyFlight;
  /** The sort key (YYYY-MM-DDTHH:mm) the item was placed by. */
  sortKey: string;
}

/**
 * Where each kind sits inside its day, using the same ranks as the staff Trip card (see lib/itinerary-rank):
 * parking and lounge before the flight, an airport arrival transfer between flight and hotel, the rest after the itinerary.
 */
const SECTION: Record<JourneyKind, string> = {
  parking: BEFORE_FLIGHT,
  lounge: BEFORE_FLIGHT,
  "flight-out": "0",
  flight: "0",
  transfer: AFTER_ITINERARY,
  hotel: "3",
  cruise: "3",
  "flight-in": "4",
  "car-hire": AFTER_ITINERARY,
  tickets: AFTER_ITINERARY,
  extra: "9",
};

/** Add-ons that, without a date of their own, close the journey instead of borrowing the first travel day. */
const ADD_ON: ReadonlySet<JourneyKind> = new Set<JourneyKind>(["parking", "lounge", "transfer", "car-hire", "tickets"]);

/** Items that happen on the way home fall back to the return date when they have no date of their own. */
const HOMEWARD: ReadonlySet<JourneyKind> = new Set<JourneyKind>(["flight-in"]);

const FAR_FUTURE = "9999-12-31";

/** What the journey is built from: the itinerary items every quote and booking carries (both detail types fit). */
export type JourneySource = Pick<
  PortalQuoteDetail,
  "travelDate" | "returnDate" | "flights" | "accommodations" | "transfers" | "carHires" | "attractionTickets" | "loungePasses" | "airportParkings" | "cruises"
> & {
  numNights: number | null;
  /** Extras bought for a booking: they have no travel date, so they close the timeline. */
  extras?: PortalBookingExtra[];
};

interface Draft extends Omit<JourneyItem, "sortKey"> {
  /** The item's own date-time, if it has one. */
  at: string | null;
  /** Overrides the kind's default place in the day (a transfer to or from the airport). */
  section?: string;
}

function sortKeyFor(d: Draft, travelDate: string | null, returnDate: string | null): string {
  const own = d.at && /^\d{4}-\d{2}-\d{2}/.exec(d.at) ? d.at : null;
  // Undated add-ons (and booking extras) go last, in the same within-day order as dated ones.
  if (!own && (d.kind === "extra" || ADD_ON.has(d.kind))) return `${FAR_FUTURE}#${(d.section ?? SECTION[d.kind])}#00:00`;
  const day = own ? own.slice(0, 10) : (HOMEWARD.has(d.kind) ? returnDate : travelDate)?.slice(0, 10) ?? FAR_FUTURE;
  // A midnight stamp on an add-on is a date stored without a time: it must not jump ahead of the day's flight.
  const time = (ADD_ON.has(d.kind) ? clockOrEmpty(own) : own && /T\d{2}:\d{2}/.test(own) ? own.slice(11, 16) : "") || "00:00";
  return `${day}#${(d.section ?? SECTION[d.kind])}#${time}`;
}

/** "Pick-up 1 Dec 2026 at 12:00"; the time is left out when the stamp is date-only (midnight). */
const pickUpLine = (value: string | null): string => {
  const day = formatDay(value);
  if (!day) return "";
  const clock = clockOrEmpty(value);
  return clock ? `Pick-up ${day} at ${clock}` : `Pick-up ${day}`;
};

const dateLine = (label: string, value: string | null): string => {
  const day = formatDay(value);
  return day ? `${label} ${day}` : "";
};

function flightDraft(f: PortalQuoteDetailFlight, index: number, legsInDirection: number): Draft {
  const kind: JourneyKind = f.flightType === "outbound" ? "flight-out" : f.flightType === "inbound" ? "flight-in" : "flight";
  const base = kind === "flight-out" ? "Outbound flight" : kind === "flight-in" ? "Return flight" : "Flight";
  const kicker = legsInDirection > 1 && f.legOrder ? `${base}, leg ${f.legOrder}` : base;
  const dep = formatClock(f.departureDateTime);
  const arr = formatClock(f.arrivalDateTime);
  const nextDay = !!(f.departureDateTime && f.arrivalDateTime && f.arrivalDateTime.slice(0, 10) > f.departureDateTime.slice(0, 10));
  const detail = [[formatDay(f.departureDateTime), f.flightNumber].filter(Boolean).join(" · ")].filter(Boolean);
  return {
    key: `flight-${index}`,
    kind,
    kicker,
    title: `${f.departingAirport || "To be confirmed"} to ${f.arrivalAirport || "to be confirmed"}`,
    detail: nextDay ? [...detail, "Lands the next day"] : detail,
    flight: { from: f.departingAirport, to: f.arrivalAirport, dep, arr, nextDay },
    at: f.departureDateTime,
  };
}

/**
 * Everything the quote includes, as one ordered timeline: every flight leg, transfer, hotel, cruise, car hire,
 * ticket, lounge pass and parking booking, in date order and, within a day, in the staff Trip card order (parking, lounge and airport
 * drop-offs before the flight; the arrival transfer between flight and hotel; car hire and tickets after). Undated add-ons and a booking's
 * extras come last. An undated flight or hotel is placed by what it is (outward on the first day, the return flight on the last).
 */
export function buildJourney(q: JourneySource): JourneyItem[] {
  const drafts: Draft[] = [];

  const outLegs = q.flights.filter((f) => f.flightType === "outbound").length;
  const inLegs = q.flights.filter((f) => f.flightType === "inbound").length;
  q.flights.forEach((f, i) => drafts.push(flightDraft(f, i, f.flightType === "inbound" ? inLegs : outLegs)));

  q.transfers.forEach((t, i) =>
    drafts.push({
      key: `transfer-${i}`,
      kind: "transfer",
      kicker: "Transfer",
      title: `${t.from || "Pick-up"} to ${t.to || "drop-off"}`,
      detail: [pickUpLine(t.pickUpTime), t.note].filter(Boolean),
      at: t.pickUpTime,
      section: transferSection(t.from, t.to),
    }),
  );

  q.accommodations.forEach((a, i) =>
    drafts.push({
      key: `hotel-${i}`,
      kind: "hotel",
      kicker: q.accommodations.length === 1 && (q.numNights ?? 0) > 0 ? `Hotel, ${q.numNights} night${q.numNights === 1 ? "" : "s"}` : "Hotel",
      title: a.name || "Accommodation",
      detail: [dateLine("Check in", a.checkInDateTime), [a.roomType, a.boardBasis].filter(Boolean).join(" · ")].filter(Boolean),
      at: a.checkInDateTime,
    }),
  );

  q.cruises.forEach((c, i) =>
    drafts.push({
      key: `cruise-${i}`,
      kind: "cruise",
      kicker: "Cruise",
      title: c.cruiseName || c.ship || "Cruise",
      detail: [
        [c.cruiseLine, c.ship].filter(Boolean).join(" · "),
        c.cabinType ? `Cabin: ${c.cabinType}` : "",
        dateLine("Sails", c.cruiseDate),
        ...c.itinerary.map((d) => `Day ${d.day}: ${[d.description, d.subDescription].filter(Boolean).join(", ")}`),
      ].filter(Boolean),
      at: c.cruiseDate,
    }),
  );

  q.carHires.forEach((c, i) =>
    drafts.push({
      key: `car-${i}`,
      kind: "car-hire",
      kicker: "Car hire",
      title: [c.pickupLocation, c.dropoffLocation].filter(Boolean).join(" to ") || "Car hire",
      detail: [c.numDays > 0 ? `${c.numDays} day${c.numDays === 1 ? "" : "s"}` : "", dateLine("Pick-up", c.pickupTime)].filter(Boolean),
      at: c.pickupTime,
    }),
  );

  q.attractionTickets.forEach((t, i) =>
    drafts.push({
      key: `ticket-${i}`,
      kind: "tickets",
      kicker: "Tickets and attractions",
      title: t.type || "Attraction tickets",
      detail: [t.numberOfTickets > 0 ? `${t.numberOfTickets} ticket${t.numberOfTickets === 1 ? "" : "s"}` : "", dateLine("Visit", t.dateOfVisit)].filter(Boolean),
      at: t.dateOfVisit,
    }),
  );

  q.loungePasses.forEach((l, i) =>
    drafts.push({
      key: `lounge-${i}`,
      kind: "lounge",
      kicker: "Airport lounge",
      title: l.airportName || "Lounge pass",
      detail: [l.terminal ? `Terminal ${l.terminal}` : "", dateLine("Use on", l.dateOfUsage), l.note].filter(Boolean),
      at: l.dateOfUsage,
    }),
  );

  q.airportParkings.forEach((p, i) =>
    drafts.push({
      key: `parking-${i}`,
      kind: "parking",
      kicker: "Airport parking",
      title: p.airportName || "Airport parking",
      detail: [p.parkingType, dateLine("From", p.parkingDate)].filter(Boolean),
      at: p.parkingDate,
    }),
  );

  (q.extras ?? []).forEach((e, i) =>
    drafts.push({
      key: `extra-${i}`,
      kind: "extra",
      kicker: e.type || "Extra",
      title: e.description || e.type || "Extra",
      detail: e.quantity > 1 ? [`Quantity ${e.quantity}`] : [],
      at: null,
    }),
  );

  return drafts
    .map((d, index) => ({ d, index, sortKey: sortKeyFor(d, q.travelDate, q.returnDate) }))
    .sort((a, b) => (a.sortKey < b.sortKey ? -1 : a.sortKey > b.sortKey ? 1 : a.index - b.index))
    .map(({ d, sortKey }) => {
      const { at: _at, section: _section, ...item } = d;
      return { ...item, sortKey };
    });
}
