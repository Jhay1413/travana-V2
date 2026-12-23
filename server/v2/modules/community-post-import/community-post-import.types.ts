import type { UpsertOutcome } from "../community-post-ingest/community-post-ingest.types";

/** One flight as the trade-portal export writes it ("from" / "to" look like "Newcastle (NCL)"). */
export interface ImportFlightLeg {
  flightNumber: string | null;
  date: string | null;
  from: string | null;
  to: string | null;
  /** HH:mm, or null when missing or not a time. */
  departs: string | null;
  arrives: string | null;
}

export const IMPORT_DEAL_TYPES = ["Package Holiday", "Hotel Only", "Cruise Package", "Hot Tub Break"] as const;
export type ImportDealType = (typeof IMPORT_DEAL_TYPES)[number];

/** One day of a cruise's itinerary (times HH:mm, null for a sea day or an unknown time). */
export interface ImportCruiseDay {
  day: number;
  date: string | null;
  port: string | null;
  arrive: string | null;
  depart: string | null;
}

/** A hotel stay before or after a cruise. */
export interface ImportCruiseHotel {
  name: string;
  nights: number;
}

/** The cruise section of a Cruise Package deal. */
export interface ImportCruise {
  cruiseLine: string;
  shipName: string;
  title: string | null;
  cabinType: string | null;
  embarkationPort: string | null;
  disembarkationPort: string | null;
  itinerary: ImportCruiseDay[];
  preHotel: ImportCruiseHotel | null;
  postHotel: ImportCruiseHotel | null;
}

/** The lodge section of a Hot Tub Break deal. */
export interface ImportLodge {
  parkName: string;
  lodgeName: string;
  lodgeCode: string | null;
  bedrooms: number | null;
  sleeps: number | null;
  /** The pets on the quote: pets_allowed true = 1, false or missing = 0, a number = that many. */
  pets: number;
  hotTub: boolean | null;
}

/** The deal fields the import uses, cleaned. Every other key of the file is kept only in raw_payload. */
export interface ImportDeal {
  supplier: string;
  captureUrl: string | null;
  /** The post's title: the hotel name, the cruise title (or "<ship> cruise"), or "<lodge>, <park>". */
  title: string;
  /** The hotel's name; the lodge's name for a hot tub break; the ship's name for a cruise (as the Deal finder shows it). */
  hotelName: string | null;
  /** Set for a Cruise Package deal. */
  cruise: ImportCruise | null;
  /** Set for a Hot Tub Break deal. */
  lodge: ImportLodge | null;
  hotelCode: string | null;
  starRating: number | null;
  adultsOnly: boolean;
  tagline: string | null;
  /** The bot's short note (e.g. "Great Deal 26% off, SALE £100"); the card hook when it fits. */
  notes: string | null;
  /** The holiday type the file states, or null (then it is guessed from the outbound flight). */
  dealType: ImportDealType | null;
  /** The file gave flights for a Hotel Only or Hot Tub Break deal; they were left out. */
  flightsIgnored: boolean;
  country: string | null;
  destination: string | null;
  resort: string | null;
  departureDate: string;
  nights: number;
  adults: number;
  children: number;
  board: string | null;
  transfer: string | null;
  roomSelected: string | null;
  outbound: ImportFlightLeg | null;
  inbound: ImportFlightLeg | null;
  currency: string;
  /** The holiday price (price.total). */
  total: number;
  highlights: string[];
  /** Hotel photos then room photos (https only, no repeats), uncapped. */
  photos: string[];
}

/** An airport written "Name (CODE)". */
export interface ParsedAirport {
  code: string | null;
  name: string | null;
}

/** What the service looked up for a hot tub break (catalogue ids, "" when not found). */
export interface ResolvedLodge {
  lodgeId: string;
  parkId: string;
}

/** A pre- or post-cruise hotel the catalogue mapper resolved (a hotel it could not resolve is left out). */
export interface ResolvedCruiseHotel {
  stay: "pre" | "post";
  nights: number;
  accommodationId: string;
}

/** What the service looked up for a cruise: the catalogue's spelling of the line and ship, and the resolved stay hotels. */
export interface ResolvedCruise {
  cruiseLine: string;
  shipName: string;
  hotels: ResolvedCruiseHotel[];
}

/** The catalogue lookups a cruise or hot tub deal needs beyond the Import Deal mapper's ids. */
export interface FormExtras {
  lodge?: ResolvedLodge;
  cruise?: ResolvedCruise;
}

export type ImportOutcome = UpsertOutcome | "failed";

export interface ImportDealResult {
  /** Position of the deal in the file (0-based). */
  index: number;
  externalId: string | null;
  title: string | null;
  outcome: ImportOutcome;
  error?: string;
  warnings: string[];
}

export interface ImportTotals {
  received: number;
  created: number;
  updated: number;
  ignored: number;
  failed: number;
}

export interface ImportResponse {
  results: ImportDealResult[];
  totals: ImportTotals;
}
