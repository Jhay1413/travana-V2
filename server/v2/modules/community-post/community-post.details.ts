import type { CommunityPost } from "@shared/schema";
import { holidayKindFromName } from "@shared/quote-form/holiday-kind";
import type {
  CommunityAirportDetail,
  CommunityCruiseDetail,
  CommunityFlightLegDetail,
  CommunityLodgeDetail,
  CommunityPostDetails,
  CommunityStayDetail,
} from "./community-post.details.types";

/** The catalogue ids a saved form refers to (only well-formed uuids: anything else is free text and is never looked up). */
export interface DetailIds {
  packageTypes: string[];
  operators: string[];
  boardBasis: string[];
  roomTypes: string[];
  airports: string[];
  accommodations: string[];
  resorts: string[];
  destinations: string[];
  countries: string[];
  parks: string[];
  lodges: string[];
}

export interface AccommodationName {
  name: string;
  starRating: number | null;
  resort: string | null;
  destination: string | null;
  countryId: string | null;
}

/** Names resolved from the ids above, by id. */
export interface DetailNames {
  packageTypes: Map<string, string>;
  operators: Map<string, string>;
  boardBasis: Map<string, string>;
  roomTypes: Map<string, string>;
  airports: Map<string, CommunityAirportDetail>;
  accommodations: Map<string, AccommodationName>;
  resorts: Map<string, { name: string; destination: string | null; countryId: string | null }>;
  destinations: Map<string, { name: string; countryId: string | null }>;
  countries: Map<string, string>;
  parks: Map<string, { name: string; location: string | null }>;
  lodges: Map<string, { name: string; sleeps: number | null; bedrooms: number | null; bathrooms: number | null }>;
}

export function emptyDetailNames(): DetailNames {
  return {
    packageTypes: new Map(), operators: new Map(), boardBasis: new Map(), roomTypes: new Map(), airports: new Map(), accommodations: new Map(),
    resorts: new Map(), destinations: new Map(), countries: new Map(), parks: new Map(), lodges: new Map(),
  };
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const text = (value: unknown): string => (typeof value === "string" ? value.trim() : "");
const textOrNull = (value: unknown): string | null => text(value) || null;
const uuidOf = (value: unknown): string => (UUID.test(text(value)) ? text(value) : "");
const count = (value: unknown): number => {
  const n = typeof value === "number" ? value : Number(value);
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : 0;
};
const rows = (value: unknown): Record<string, unknown>[] =>
  Array.isArray(value) ? value.filter((v): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v)) : [];

const LEG_PREFIXES = ["outbound", "inbound"] as const;

/** Every catalogue id the saved form carries (empty for a scraped deal). */
export function collectDetailIds(saved: Record<string, unknown> | null): DetailIds {
  const ids: DetailIds = {
    packageTypes: [], operators: [], boardBasis: [], roomTypes: [], airports: [], accommodations: [], resorts: [], destinations: [], countries: [], parks: [], lodges: [],
  };
  if (!saved) return ids;
  const add = (list: string[], value: unknown) => {
    const id = uuidOf(value);
    if (id && !list.includes(id)) list.push(id);
  };
  add(ids.packageTypes, saved.packageType);
  add(ids.operators, saved.tourOperatorId);
  add(ids.boardBasis, saved.boardBasisId);
  add(ids.roomTypes, saved.roomType);
  add(ids.accommodations, saved.accommodationId);
  add(ids.resorts, saved.resort);
  add(ids.destinations, saved.destination);
  add(ids.countries, saved.country);
  add(ids.parks, saved.parkId);
  add(ids.lodges, saved.lodgeId);
  for (const prefix of LEG_PREFIXES) {
    add(ids.airports, saved[`${prefix}DepartAirportId`]);
    add(ids.airports, saved[`${prefix}ArriveAirportId`]);
    for (const leg of rows(saved[`${prefix}ConnectingLegs`])) {
      add(ids.airports, leg.departAirportId);
      add(ids.airports, leg.arriveAirportId);
    }
  }
  return ids;
}

/** YYYY-MM-DD + n nights, or null when the date is not valid. */
export function addNights(date: string | null, nights: number | null): string | null {
  if (!date || !nights || nights < 1 || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return null;
  const d = new Date(`${date}T00:00:00Z`);
  if (Number.isNaN(d.getTime())) return null;
  d.setUTCDate(d.getUTCDate() + nights);
  return d.toISOString().slice(0, 10);
}

const dateOf = (value: unknown): string | null => {
  const v = text(value);
  return /^\d{4}-\d{2}-\d{2}/.test(v) ? v.slice(0, 10) : null;
};
const timeOf = (value: unknown): string | null => {
  const v = text(value);
  return /^\d{2}:\d{2}/.test(v) ? v.slice(0, 5) : null;
};

function leg(
  names: DetailNames,
  fromId: unknown,
  toId: unknown,
  departDate: unknown,
  departTime: unknown,
  arriveDate: unknown,
  arriveTime: unknown,
  flightNumber: unknown,
): CommunityFlightLegDetail | null {
  const result: CommunityFlightLegDetail = {
    from: names.airports.get(uuidOf(fromId)) ?? null,
    to: names.airports.get(uuidOf(toId)) ?? null,
    departDate: dateOf(departDate),
    departTime: timeOf(departTime),
    arriveDate: dateOf(arriveDate),
    arriveTime: timeOf(arriveTime),
    flightNumber: textOrNull(flightNumber),
  };
  return result.from || result.to || result.flightNumber || result.departDate || result.departTime ? result : null;
}

function legsOf(saved: Record<string, unknown>, prefix: (typeof LEG_PREFIXES)[number], names: DetailNames): CommunityFlightLegDetail[] {
  const main = leg(
    names, saved[`${prefix}DepartAirportId`], saved[`${prefix}ArriveAirportId`], saved[`${prefix}DepartDate`], saved[`${prefix}DepartTime`],
    saved[`${prefix}ArriveDate`], saved[`${prefix}ArriveTime`], saved[`${prefix}FlightNumber`],
  );
  const connecting = rows(saved[`${prefix}ConnectingLegs`]).map((l) =>
    leg(names, l.departAirportId, l.arriveAirportId, l.departDate, l.departTime, l.arriveDate, l.arriveTime, l.flightNumber),
  );
  return [main, ...connecting].filter((l): l is CommunityFlightLegDetail => l !== null);
}

function cruiseOf(saved: Record<string, unknown>): CommunityCruiseDetail | null {
  const itinerary = rows(saved.cruiseItinerary)
    .map((d, i) => ({ day: count(d.day) || i + 1, description: text(d.description), subDescription: textOrNull(d.subDescription) }))
    .filter((d) => d.description);
  const cruise: CommunityCruiseDetail = {
    title: textOrNull(saved.cruiseTitle),
    line: textOrNull(saved.cruiseLine),
    ship: textOrNull(saved.shipName),
    sailingDate: dateOf(saved.cruiseDate),
    cabinType: textOrNull(saved.cabinType),
    embarkation: textOrNull(saved.embarkation),
    debarkation: textOrNull(saved.debarkation),
    extras: textOrNull(saved.cruiseExtras),
    cruiseOnly: saved.cruiseOnly === true,
    preStayNights: count(saved.preCruiseStay),
    postStayNights: count(saved.postCruiseStay),
    itinerary,
  };
  const any = cruise.title || cruise.line || cruise.ship || cruise.sailingDate || cruise.cabinType || cruise.embarkation || cruise.debarkation || cruise.extras || itinerary.length > 0;
  return any ? cruise : null;
}

function lodgeOf(saved: Record<string, unknown>, names: DetailNames): CommunityLodgeDetail | null {
  const park = names.parks.get(uuidOf(saved.parkId));
  const lodge = names.lodges.get(uuidOf(saved.lodgeId));
  if (!park && !lodge) return null;
  return {
    parkName: park?.name ?? null,
    parkLocation: park?.location ?? null,
    lodgeName: lodge?.name ?? null,
    sleeps: lodge?.sleeps ?? null,
    bedrooms: lodge?.bedrooms ?? null,
    bathrooms: lodge?.bathrooms ?? null,
    pets: count(saved.pets),
  };
}

/** Hotel, place and board: the resolved catalogue names first, the post's own plain columns for anything the form leaves out. */
function stayOf(post: CommunityPost, saved: Record<string, unknown> | null, names: DetailNames): CommunityStayDetail | null {
  const accommodation = names.accommodations.get(uuidOf(saved?.accommodationId));
  const resortRow = names.resorts.get(uuidOf(saved?.resort));
  const destinationRow = names.destinations.get(uuidOf(saved?.destination));
  const countryId = accommodation?.countryId ?? resortRow?.countryId ?? destinationRow?.countryId ?? uuidOf(saved?.country);
  const formStar = Number(text(saved?.starRating));
  const stay: CommunityStayDetail = {
    hotelName: accommodation?.name ?? post.hotel_name?.trim() ?? null,
    starRating: accommodation?.starRating ?? (Number.isInteger(formStar) && formStar >= 1 && formStar <= 5 ? formStar : null),
    resort: accommodation?.resort ?? resortRow?.name ?? null,
    destination: accommodation?.destination ?? resortRow?.destination ?? destinationRow?.name ?? post.destination?.trim() ?? null,
    country: (countryId ? names.countries.get(countryId) : undefined) ?? post.country?.trim() ?? null,
    boardBasis: names.boardBasis.get(uuidOf(saved?.boardBasisId)) ?? post.board_basis?.trim() ?? null,
    roomType: names.roomTypes.get(uuidOf(saved?.roomType)) ?? (saved && !uuidOf(saved.roomType) ? textOrNull(saved.roomType) : null),
    checkInDate: dateOf(saved?.checkInDate),
    checkInTime: timeOf(saved?.checkInTime),
  };
  return Object.values(stay).some((v) => v !== null && v !== "") ? stay : null;
}

/**
 * The popup's data for one post: the saved form (a Deal finder's post) with its catalogue ids shown as names, else only the
 * post's plain columns (a scraped deal). Commission, discounts, extras' costs, notes, tags and every internal id are left out.
 */
export function buildPostDetails(post: CommunityPost, names: DetailNames): CommunityPostDetails {
  const saved = post.form_values && Object.keys(post.form_values).length > 0 ? post.form_values : null;
  const packageType = saved ? (names.packageTypes.get(uuidOf(saved.packageType)) ?? null) : null;
  const kind = holidayKindFromName(packageType);
  const nights = post.nights ?? (saved ? count(saved.nights) || null : null);
  const showFlights = saved !== null && kind !== "hot-tub" && !(kind === "cruise" && saved.cruiseOnly === true);
  const outbound = showFlights ? legsOf(saved, "outbound", names) : [];
  const inbound = showFlights ? legsOf(saved, "inbound", names) : [];
  const adults = saved ? count(saved.passengersAdults) : 0;
  const children = saved ? count(saved.passengersChildren) : 0;
  const infants = saved ? count(saved.passengersInfants) : 0;
  const transfer = textOrNull(saved?.transferType);

  return {
    id: post.id,
    packageType,
    tourOperator: names.operators.get(uuidOf(saved?.tourOperatorId)) ?? post.tour_operator?.trim() ?? null,
    travelDate: post.travel_date,
    returnDate: addNights(post.travel_date, nights),
    nights,
    travellers: saved && adults + children + infants > 0 ? { adults, children, infants } : null,
    transferType: transfer && transfer.toLowerCase() !== "none" ? transfer : null,
    flightMeals: saved && showFlights && outbound.length + inbound.length > 0 ? text(saved.flightMeals).toLowerCase() === "yes" : null,
    stay: kind === "flight-only" || kind === "cruise" ? null : stayOf(post, saved, names),
    flights: outbound.length + inbound.length > 0 ? { outbound, inbound } : null,
    cruise: saved && kind === "cruise" ? cruiseOf(saved) : null,
    lodge: saved && kind === "hot-tub" ? lodgeOf(saved, names) : null,
  };
}
