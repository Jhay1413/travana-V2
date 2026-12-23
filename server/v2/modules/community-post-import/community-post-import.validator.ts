import { z } from "zod";
import { COMMUNITY_POST_BATCH_MAX } from "../community-post-ingest/community-post-ingest.validator";
import {
  IMPORT_DEAL_TYPES,
  type ImportCruise,
  type ImportCruiseDay,
  type ImportCruiseHotel,
  type ImportDeal,
  type ImportDealType,
  type ImportFlightLeg,
  type ImportLodge,
} from "./community-post-import.types";

/** Most deals one file may hold (the same cap as the scraper's batch). */
export const COMMUNITY_IMPORT_MAX_DEALS = COMMUNITY_POST_BATCH_MAX;

/**
 * The request body is the parsed file: one deal (an object), many (an array) or { deals: [...] }. Each deal is checked one by
 * one in the service so a bad deal never fails the rest.
 */
const MAX_MESSAGE = `At most ${COMMUNITY_IMPORT_MAX_DEALS} deals per import`;

export const importCommunityPostsSchema = z.object({
  body: z.unknown().superRefine((body, ctx) => {
    const list = Array.isArray(body) ? body : body && typeof body === "object" && Array.isArray((body as { deals?: unknown }).deals) ? (body as { deals: unknown[] }).deals : null;
    if (list) {
      if (list.length === 0) ctx.addIssue({ code: z.ZodIssueCode.custom, message: "The file has no deals" });
      else if (list.length > COMMUNITY_IMPORT_MAX_DEALS) ctx.addIssue({ code: z.ZodIssueCode.custom, message: MAX_MESSAGE });
    } else if (!body || typeof body !== "object") {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: "The file must hold a deal, a list of deals or { deals: [...] }" });
    }
  }),
});

/** The deals in a validated body, in file order. */
export function extractDeals(body: unknown): unknown[] {
  if (Array.isArray(body)) return body;
  if (body && typeof body === "object" && Array.isArray((body as { deals?: unknown }).deals)) return (body as { deals: unknown[] }).deals;
  return [body];
}

const optionalText = (max: number) =>
  z
    .string()
    .nullish()
    .transform((v) => (v ?? "").trim().slice(0, max) || null);

const requiredText = (max: number, label: string) =>
  z
    .string({ required_error: `${label} is required`, invalid_type_error: `${label} must be text` })
    .transform((v) => v.trim())
    .refine((v) => v.length > 0, `${label} is required`)
    .refine((v) => v.length <= max, `${label} must be at most ${max} characters`);

const isRealDate = (v: string): boolean => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(v)) return false;
  const d = new Date(`${v}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === v;
};

/** A leg's date or time that is not in the expected shape is dropped (the agent fills it in), never a failure. */
const lenientDate = z
  .unknown()
  .transform((v) => (typeof v === "string" && isRealDate(v.trim()) ? v.trim() : null));
const lenientTime = z.unknown().transform((v) => {
  if (typeof v !== "string") return null;
  const match = /^(\d{1,2}):(\d{2})/.exec(v.trim());
  if (!match) return null;
  const hours = Number(match[1]);
  const minutes = Number(match[2]);
  return hours <= 23 && minutes <= 59 ? `${String(hours).padStart(2, "0")}:${match[2]}` : null;
});
const lenientText = (max: number) => z.unknown().transform((v) => (typeof v === "string" ? v.trim().slice(0, max) || null : null));

const flightLeg = z
  .object({
    flight_number: lenientText(20),
    date: lenientDate,
    from: lenientText(120),
    to: lenientText(120),
    departs: lenientTime,
    arrives: lenientTime,
  })
  .nullish()
  .transform((leg): ImportFlightLeg | null =>
    leg ? { flightNumber: leg.flight_number, date: leg.date, from: leg.from, to: leg.to, departs: leg.departs, arrives: leg.arrives } : null,
  );

const httpsList = (list: unknown): string[] => {
  if (!Array.isArray(list)) return [];
  const urls = list.filter((v): v is string => typeof v === "string").map((v) => v.trim());
  return urls.filter((v) => {
    try {
      return new URL(v).protocol === "https:";
    } catch {
      return false;
    }
  });
};

/** A day of the itinerary: a bad date or time is dropped, a row with no usable day number is left out. */
const cruiseDay = z
  .object({ day: z.unknown(), date: lenientDate, port: lenientText(150), arrive: lenientTime, depart: lenientTime })
  .transform((d): ImportCruiseDay | null => {
    const day = typeof d.day === "number" && Number.isInteger(d.day) && d.day >= 0 && d.day <= 400 ? d.day : null;
    return day === null ? null : { day, date: d.date, port: d.port, arrive: d.arrive, depart: d.depart };
  });

const stayHotel = z
  .object({ name: lenientText(200), nights: z.unknown() })
  .nullish()
  .transform((h): ImportCruiseHotel | null => {
    const nights = typeof h?.nights === "number" && Number.isInteger(h.nights) ? h.nights : 0;
    return h?.name && nights >= 1 && nights <= 60 ? { name: h.name, nights } : null;
  });

const cruiseSchema = z.object({
  cruise_line: requiredText(100, "cruise.cruise_line"),
  ship_name: requiredText(100, "cruise.ship_name"),
  title: optionalText(200),
  cabin_type: optionalText(100),
  embarkation_port: optionalText(150),
  disembarkation_port: optionalText(150),
  itinerary: z.unknown().transform((v): ImportCruiseDay[] =>
    Array.isArray(v) ? v.flatMap((d) => { const r = cruiseDay.safeParse(d); return r.success && r.data ? [r.data] : []; }) : [],
  ),
  pre_cruise_hotel: stayHotel,
  post_cruise_hotel: stayHotel,
});

const lenientCount = z.unknown().transform((v) => (typeof v === "number" && Number.isInteger(v) && v >= 0 && v <= 99 ? v : null));

const lodgeSchema = z.object({
  park_name: requiredText(150, "lodge.park_name"),
  lodge_name: requiredText(150, "lodge.lodge_name"),
  lodge_code: optionalText(60),
  bedrooms: lenientCount,
  sleeps: lenientCount,
  pets_allowed: z.unknown(),
  hot_tub: z.unknown(),
});

/** The first problem of a section, named by its field ("cruise.ship_name is required"). */
function sectionError(section: string, error: z.ZodError): string {
  const issue = error.errors[0];
  const path = `${section}.${issue?.path.join(".")}`;
  const message = issue?.message ?? "Invalid";
  return message.startsWith(section) ? message : `${path}: ${message}`;
}

/** Case-insensitive, trimmed; empty means "not given". */
const dealTypeField = z
  .string()
  .nullish()
  .transform((v) => (v ?? "").trim())
  .refine((v) => v === "" || IMPORT_DEAL_TYPES.some((t) => t.toLowerCase() === v.toLowerCase()), `must be one of ${IMPORT_DEAL_TYPES.join(", ")}`)
  .transform((v): ImportDealType | null => IMPORT_DEAL_TYPES.find((t) => t.toLowerCase() === v.toLowerCase()) ?? null);

const dealSchema = z.object({
  deal_type: dealTypeField,
  notes: optionalText(300),
  source: z.object({ supplier: requiredText(100, "source.supplier"), capture_url: optionalText(2000) }),
  // Required only for a hotel deal (Package Holiday / Hotel Only); checked below so a cruise or hot tub deal needs none.
  hotel: z
    .object({
      name: requiredText(200, "hotel.name"),
      hotel_code: optionalText(60),
      star_rating: z.number().min(0).max(7).nullish().transform((v) => v ?? null),
      adults_only: z.boolean().nullish().transform((v) => v === true),
      tagline: optionalText(300),
    })
    .nullish(),
  cruise: z.unknown(),
  lodge: z.unknown(),
  destination: z
    .object({ country: optionalText(100), destination: optionalText(150), resort: optionalText(150) })
    .nullish()
    .transform((v) => v ?? { country: null, destination: null, resort: null }),
  trip: z.object({
    departure_date: z.string({ required_error: "trip.departure_date is required" }).refine(isRealDate, "trip.departure_date must be YYYY-MM-DD"),
    nights: z.number({ required_error: "trip.nights is required", invalid_type_error: "trip.nights must be a number" }).int().min(1, "trip.nights must be at least 1").max(365, "trip.nights must be at most 365"),
    adults: z.number().int().min(1).max(20).nullish().transform((v) => v ?? 2),
    children: z.number().int().min(0).max(20).nullish().transform((v) => v ?? 0),
    board: optionalText(60),
    transfer: optionalText(60),
  }),
  room: z.object({ selected: optionalText(120) }).nullish().transform((v) => v ?? { selected: null }),
  flights: z.object({ outbound: flightLeg, inbound: flightLeg }).nullish().transform((v) => v ?? { outbound: null, inbound: null }),
  price: z.object({
    currency: z
      .string()
      .regex(/^[A-Za-z]{3}$/, "price.currency must be a 3-letter code")
      .nullish()
      .transform((v) => (v ? v.toUpperCase() : "GBP")),
    total: z.number({ required_error: "price.total is required", invalid_type_error: "price.total must be a number" }).min(0).max(99_999_999),
  }),
  highlights: z.unknown().transform((v) => (Array.isArray(v) ? v.filter((h): h is string => typeof h === "string").map((h) => h.trim()).filter(Boolean) : [])),
  images: z
    .object({ hotel_photos: z.unknown(), room_photos: z.unknown() })
    .nullish()
    .transform((v) => Array.from(new Set([...httpsList(v?.hotel_photos), ...httpsList(v?.room_photos)]))),
});

export type ParsedImportDeal = { ok: true; deal: ImportDeal } | { ok: false; error: string };

/** Checks one deal of the file (unknown keys are ignored). The error names the first problem. */
export function parseImportDeal(item: unknown): ParsedImportDeal {
  if (!item || typeof item !== "object" || Array.isArray(item)) return { ok: false, error: "The deal must be an object" };
  const parsed = dealSchema.safeParse(item);
  if (!parsed.success) {
    const issue = parsed.error.errors[0];
    const path = issue?.path.join(".");
    const message = issue?.message ?? "Invalid deal";
    return { ok: false, error: path && !message.startsWith(path) ? `${path}: ${message}` : message };
  }
  const d = parsed.data;
  const isCruise = d.deal_type === "Cruise Package";
  const isLodge = d.deal_type === "Hot Tub Break";
  let cruise: ImportCruise | null = null;
  let lodge: ImportLodge | null = null;
  if (isCruise) {
    const c = cruiseSchema.safeParse(d.cruise ?? {});
    if (!c.success) return { ok: false, error: sectionError("cruise", c.error) };
    const v = c.data;
    cruise = {
      cruiseLine: v.cruise_line,
      shipName: v.ship_name,
      title: v.title,
      cabinType: v.cabin_type,
      embarkationPort: v.embarkation_port,
      disembarkationPort: v.disembarkation_port,
      itinerary: v.itinerary,
      preHotel: v.pre_cruise_hotel,
      postHotel: v.post_cruise_hotel,
    };
  } else if (isLodge) {
    const l = lodgeSchema.safeParse(d.lodge ?? {});
    if (!l.success) return { ok: false, error: sectionError("lodge", l.error) };
    const v = l.data;
    const pets = typeof v.pets_allowed === "number" && Number.isInteger(v.pets_allowed) && v.pets_allowed >= 0 && v.pets_allowed <= 10 ? v.pets_allowed : v.pets_allowed === true ? 1 : 0;
    lodge = {
      parkName: v.park_name,
      lodgeName: v.lodge_name,
      lodgeCode: v.lodge_code,
      bedrooms: v.bedrooms,
      sleeps: v.sleeps,
      pets,
      hotTub: typeof v.hot_tub === "boolean" ? v.hot_tub : null,
    };
  } else if (!d.hotel) {
    return { ok: false, error: "hotel.name is required" };
  }
  const hotel = d.hotel ?? null;
  // A hot tub break has no flights; a Hotel Only deal ignores them too.
  const noFlights = d.deal_type === "Hotel Only" || isLodge;
  const flightsIgnored = noFlights && Boolean(d.flights.outbound || d.flights.inbound);
  const title = cruise ? cruise.title ?? `${cruise.shipName} cruise` : lodge ? `${lodge.lodgeName}, ${lodge.parkName}` : (hotel?.name ?? "");
  const country = d.destination.country ?? (isLodge ? "United Kingdom" : null);
  return {
    ok: true,
    deal: {
      supplier: d.source.supplier,
      captureUrl: d.source.capture_url,
      title,
      hotelName: lodge ? lodge.lodgeName : cruise ? cruise.shipName : (hotel?.name ?? null),
      cruise,
      lodge,
      hotelCode: hotel?.hotel_code ?? lodge?.lodgeCode ?? null,
      starRating: hotel?.star_rating ?? null,
      adultsOnly: hotel?.adults_only ?? false,
      tagline: hotel?.tagline ?? null,
      notes: d.notes,
      dealType: d.deal_type,
      flightsIgnored,
      country,
      destination: d.destination.destination,
      resort: d.destination.resort,
      departureDate: d.trip.departure_date,
      nights: d.trip.nights,
      adults: d.trip.adults,
      children: d.trip.children,
      board: d.trip.board,
      transfer: d.trip.transfer,
      roomSelected: d.room.selected,
      outbound: noFlights ? null : d.flights.outbound,
      inbound: noFlights ? null : d.flights.inbound,
      currency: d.price.currency,
      total: d.price.total,
      highlights: d.highlights,
      photos: d.images,
    },
  };
}
