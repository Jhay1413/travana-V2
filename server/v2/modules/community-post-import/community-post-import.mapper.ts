import type { QuoteFormValues } from "@shared/quote-form/quote-form.types";
import { COMMUNITY_HOOK_MAX } from "@shared/community/community-feed.contract";
import type { CommunityPostInput } from "../community-post-ingest/community-post-ingest.types";
import { parseCommunityPostBody } from "../community-post-ingest/community-post-ingest.validator";
import type { jsonMapperService } from "../json-mapper/json-mapper.service";
import type { FormExtras, ImportCruiseDay, ImportDeal, ImportFlightLeg, ParsedAirport } from "./community-post-import.types";

type MapperInput = Parameters<typeof jsonMapperService.mapJsonToIds>[0];
type MappedIds = Awaited<ReturnType<typeof jsonMapperService.mapJsonToIds>>;

export const IMPORT_PACKAGE_TYPE_NAME = "Package Holiday";
export const IMPORT_HOTEL_ONLY_TYPE_NAME = "Hotel Only";
export const IMPORT_CRUISE_TYPE_NAME = "Cruise Package";
export const IMPORT_HOT_TUB_TYPE_NAME = "Hot Tub Break";
const CAPTION_MAX = 500;

const slug = (value: string, max: number): string =>
  value.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, max).replace(/-+$/, "");

/** "Rhodes, Diagoras (RHO)" -> { code: "RHO", name: "Rhodes, Diagoras" }; text with no code is a name only. */
export function parseAirport(text: string | null): ParsedAirport {
  const value = (text ?? "").trim();
  if (!value) return { code: null, name: null };
  const match = /^(.*?)\s*\(([A-Za-z]{3})\)\s*$/.exec(value);
  if (match) return { code: match[2].toUpperCase(), name: match[1].trim() || null };
  return /^[A-Za-z]{3}$/.test(value) ? { code: value.toUpperCase(), name: null } : { code: null, name: value };
}

/**
 * The file has no id, so one is derived: supplier, hotel code (hotel name when there is none), departure date and the
 * outbound departure airport and nights, e.g. "easyjet-holidays:grrh0136:2028-09-23:ncl:7n". The same deal always gets the same id.
 * A cruise uses supplier:ship:date:nights (plus the departure airport when it has flights); a hot tub break uses
 * supplier:lodge code (lodge name when none):date:nights.
 */
export function buildExternalId(deal: ImportDeal): string {
  const airport = parseAirport(deal.outbound?.from ?? null);
  if (deal.cruise) {
    const parts = [slug(deal.supplier, 50) || "supplier", slug(deal.cruise.shipName, 70) || "ship", deal.departureDate, `${deal.nights}n`];
    if (hasOutboundFlight(deal)) parts.push(airport.code ? airport.code.toLowerCase() : slug(airport.name ?? "", 30) || "none");
    return parts.join(":");
  }
  if (deal.lodge) {
    return [slug(deal.supplier, 50) || "supplier", slug(deal.lodge.lodgeCode || deal.lodge.lodgeName, 70) || "lodge", deal.departureDate, `${deal.nights}n`].join(":");
  }
  const parts = [
    slug(deal.supplier, 50) || "supplier",
    slug(deal.hotelCode || deal.hotelName || deal.title, 70) || "hotel",
    deal.departureDate,
    airport.code ? airport.code.toLowerCase() : slug(airport.name ?? "", 30) || "none",
    `${deal.nights}n`,
  ];
  return parts.join(":");
}

/**
 * The card hook: the bot's notes when they fit COMMUNITY_HOOK_MAX, else the longest leading run of comma-separated parts that
 * fits; with no usable notes, the tagline when it fits; else none.
 */
export function buildHook(deal: ImportDeal): string | null {
  const parts = (deal.notes ?? "").split(",").map((p) => p.trim()).filter(Boolean);
  let hook = "";
  for (const part of parts) {
    const next = hook ? `${hook}, ${part}` : part;
    if (next.length > COMMUNITY_HOOK_MAX) break;
    hook = next;
  }
  if (hook) return hook;
  return deal.tagline && deal.tagline.length <= COMMUNITY_HOOK_MAX ? deal.tagline : null;
}

/** The holiday type: the file's deal_type when given, else Package Holiday with an outbound flight and Hotel Only without. */
export function holidayTypeName(deal: ImportDeal): string {
  return deal.dealType ?? (hasOutboundFlight(deal) ? IMPORT_PACKAGE_TYPE_NAME : IMPORT_HOTEL_ONLY_TYPE_NAME);
}

export function hasOutboundFlight(deal: ImportDeal): boolean {
  return Boolean(deal.outbound && (deal.outbound.from || deal.outbound.flightNumber));
}

/** The first 10 photos: hotel photos, then room photos (the post's own limit). */
export function importPhotos(deal: ImportDeal): string[] {
  return deal.photos.slice(0, 10);
}

/** Money for the post: the holiday price (price.total). */
export function holidayPrice(deal: ImportDeal): number {
  return Number(deal.total.toFixed(2));
}

/** The price per person: the holiday price over the adults, two places. */
export function pricePerPerson(deal: ImportDeal): number {
  return Number((deal.total / Math.max(deal.adults, 1)).toFixed(2));
}

/** A transfer the form's dropdown knows: "Shared transfer" / "Private transfer", anything else is None. */
export function formTransferType(transfer: string | null): string {
  const value = (transfer ?? "").toLowerCase();
  if (value.includes("shared")) return "Shared Transfer";
  if (value.includes("private")) return "Private Transfer";
  return "None";
}

/** The post columns of a deal, cleaned by the same rules as a scraper delivery (HTML stripped, length limits). */
export function toPostInput(deal: ImportDeal): CommunityPostInput {
  const hook = buildHook(deal);
  const joined = deal.highlights.join(" · ");
  const caption = joined && joined.length <= CAPTION_MAX ? joined : null;
  const dealUrl = deal.captureUrl && /^https:\/\//i.test(deal.captureUrl) ? deal.captureUrl : null;
  return parseCommunityPostBody({
    title: deal.title,
    subtitle: deal.tagline,
    destination: deal.destination,
    country: deal.country,
    hotelName: deal.hotelName,
    tourOperator: deal.supplier,
    departureAirport: deal.outbound?.from ?? null,
    boardBasis: deal.board,
    nights: deal.nights,
    travelDate: deal.departureDate,
    price: holidayPrice(deal),
    priceBasis: "total",
    currency: deal.currency,
    dealUrl,
    hook,
    caption,
    whoFor: deal.adultsOnly ? "Adults only" : null,
    holidayType: holidayTypeName(deal),
    images: importPhotos(deal),
    sourceUpdatedAt: null,
  });
}

/**
 * The text the Import Deal mapper turns into catalogue ids. No tour operator is passed: the operator is only kept by name
 * on the post and resolved per agency when the post is added.
 */
export function toMapperInput(deal: ImportDeal): MapperInput {
  const out = parseAirport(deal.outbound?.from ?? null);
  const outArrive = parseAirport(deal.outbound?.to ?? null);
  const inDepart = parseAirport(deal.inbound?.from ?? null);
  const inArrive = parseAirport(deal.inbound?.to ?? null);
  const optional = <K extends keyof MapperInput>(key: K, value: MapperInput[K] | null): Partial<MapperInput> => (value ? { [key]: value } : {});
  return {
    country: deal.country ?? undefined,
    destination: deal.destination ?? undefined,
    resort: deal.resort ?? undefined,
    // A cruise has no hotel and a hot tub break's lodge is matched by the service (the mapper would create it).
    ...(deal.cruise || deal.lodge ? {} : { accommodation: deal.hotelName ?? undefined }),
    boardBasis: deal.board ?? undefined,
    quoteTitle: deal.title,
    ...optional("outboundDepartAirport", out.code),
    ...optional("outboundDepartAirportName", out.name),
    ...optional("outboundArriveAirport", outArrive.code),
    ...optional("outboundArriveAirportName", outArrive.name),
    ...optional("inboundDepartAirport", inDepart.code),
    ...optional("inboundDepartAirportName", inDepart.name),
    ...optional("inboundArriveAirport", inArrive.code),
    ...optional("inboundArriveAirportName", inArrive.name),
    // A cruise's pre / post hotels are resolved with the catalogue like any extra hotel (country is inferred per hotel).
    ...(deal.cruise ? { extraAccommodations: cruiseStayHotels(deal).map((h) => ({ accommodation: h.name })) } : {}),
  };
}

/** The cruise's pre hotel then post hotel (the ones the file gave), with which stay each is. */
export function cruiseStayHotels(deal: ImportDeal): { stay: "pre" | "post"; name: string; nights: number }[] {
  if (!deal.cruise) return [];
  return [
    ...(deal.cruise.preHotel ? [{ stay: "pre" as const, ...deal.cruise.preHotel }] : []),
    ...(deal.cruise.postHotel ? [{ stay: "post" as const, ...deal.cruise.postHotel }] : []),
  ];
}

function addDays(date: string, days: number): string {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}
const addDay = (date: string): string => addDays(date, 1);

/** An itinerary day as the form's row: the port (or "At sea") with its times underneath. */
export function itineraryRow(d: ImportCruiseDay): { day: number; description: string; subDescription: string } {
  const times = [d.arrive ? `Arrive ${d.arrive}` : "", d.depart ? `Depart ${d.depart}` : ""].filter(Boolean).join(", ");
  return { day: d.day, description: d.port ?? "At sea", subDescription: times };
}

/** A flight lands the next day when it lands at an earlier clock time than it left. */
function arrivalDate(leg: ImportFlightLeg): string {
  if (!leg.date) return "";
  return leg.departs && leg.arrives && leg.arrives < leg.departs ? addDay(leg.date) : leg.date;
}

type FormKeys =
  | "outboundDepartDate" | "outboundDepartTime" | "outboundArriveDate" | "outboundArriveTime" | "outboundFlightNumber"
  | "inboundDepartDate" | "inboundDepartTime" | "inboundArriveDate" | "inboundArriveTime" | "inboundFlightNumber";

function legFields(prefix: "outbound" | "inbound", leg: ImportFlightLeg | null): Pick<QuoteFormValues, FormKeys> {
  const blank = { depDate: "", depTime: "", arrDate: "", arrTime: "", number: "" };
  const v = leg ? { depDate: leg.date ?? "", depTime: leg.departs ?? "", arrDate: arrivalDate(leg), arrTime: leg.arrives ?? "", number: leg.flightNumber ?? "" } : blank;
  return {
    [`${prefix}DepartDate`]: v.depDate,
    [`${prefix}DepartTime`]: v.depTime,
    [`${prefix}ArriveDate`]: v.arrDate,
    [`${prefix}ArriveTime`]: v.arrTime,
    [`${prefix}FlightNumber`]: v.number,
  } as Pick<QuoteFormValues, FormKeys>;
}

/**
 * The quote form a post stores in form_values (the same shape a Deal finder's post stores): both flights, the hotel, room,
 * board, transfer type, nights and the holiday price. The tour operator is left blank (the Add path resolves the post's
 * operator name per agency); commission, discount and service charge are 0. Description, nearby places, promo and deposit
 * stay in raw_payload only.
 */
export function buildFormValues(deal: ImportDeal, ids: MappedIds, holidayTypeId: string, dealUrl: string | null, extras: FormExtras = {}): Partial<QuoteFormValues> {
  const flights = hasOutboundFlight(deal);
  return {
    packageType: holidayTypeId,
    quoteTitle: deal.title,
    quoteLink: dealUrl ?? "",
    tourOperatorId: "",
    travelDate: deal.departureDate,
    nights: deal.nights,
    passengersAdults: deal.adults,
    passengersChildren: deal.children,
    transferType: formTransferType(deal.transfer),
    country: ids.countryId,
    destination: ids.destinationId,
    resort: ids.resortId,
    accommodationId: deal.cruise || deal.lodge ? "" : ids.accommodationId,
    boardBasisId: ids.boardBasisId,
    checkInDate: deal.departureDate,
    roomType: deal.roomSelected ?? "",
    starRating: deal.starRating ? String(deal.starRating) : "",
    ...(flights
      ? {
          outboundDepartAirportId: ids.outboundDepartAirportId,
          outboundArriveAirportId: ids.outboundArriveAirportId,
          inboundDepartAirportId: ids.inboundDepartAirportId,
          inboundArriveAirportId: ids.inboundArriveAirportId,
          ...legFields("outbound", deal.outbound),
          ...legFields("inbound", deal.inbound),
        }
      : {}),
    ...(deal.lodge ? { parkId: extras.lodge?.parkId ?? "", lodgeId: extras.lodge?.lodgeId ?? "", pets: deal.lodge.pets } : {}),
    ...(deal.cruise ? cruiseFormValues(deal, extras) : {}),
    price: holidayPrice(deal),
    pricePerPerson: pricePerPerson(deal),
    commission: 0,
    discount: 0,
    serviceCharge: 0,
  };
}

/**
 * The Cruise section of the form (the same fields Fill from iSell sets; cruiseLine and shipName are the catalogue's names, not
 * ids) and the hotel stays around it as cruise-stay rows ("pre" checks in before the sailing date, "post" on the day the
 * cruise ends). Only hotels the catalogue resolved become rows.
 */
function cruiseFormValues(deal: ImportDeal, extras: FormExtras): Partial<QuoteFormValues> {
  const cruise = deal.cruise;
  if (!cruise) return {};
  const hotels = extras.cruise?.hotels ?? [];
  const pre = hotels.find((h) => h.stay === "pre");
  const post = hotels.find((h) => h.stay === "post");
  const row = (h: NonNullable<typeof pre>) => ({
    bookingRef: "",
    tourOperatorId: "",
    cost: 0,
    commission: 0,
    isIncludedInPackage: true,
    accommodationId: h.accommodationId,
    boardBasisId: "",
    roomType: "",
    checkInDate: h.stay === "pre" ? addDays(deal.departureDate, -h.nights) : addDays(deal.departureDate, deal.nights),
    checkInTime: "",
    noOfNights: h.nights,
    cruiseStay: h.stay,
  });
  return {
    cruiseTitle: cruise.title ?? deal.title,
    cruiseLine: extras.cruise?.cruiseLine ?? cruise.cruiseLine,
    shipName: extras.cruise?.shipName ?? cruise.shipName,
    cruiseDate: deal.departureDate,
    cabinType: cruise.cabinType ?? "",
    embarkation: cruise.embarkationPort ?? "",
    debarkation: cruise.disembarkationPort ?? "",
    cruiseOnly: !hasOutboundFlight(deal),
    cruiseItinerary: cruise.itinerary.map(itineraryRow),
    preCruiseStay: pre?.nights ?? 0,
    postCruiseStay: post?.nights ?? 0,
    extraAccommodations: [...(pre ? [row(pre)] : []), ...(post ? [row(post)] : [])],
  };
}
