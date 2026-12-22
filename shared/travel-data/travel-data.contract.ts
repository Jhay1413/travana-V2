/**
 * Travel data page: request / response contract shared by the server and the client.
 *
 * Two API surfaces:
 *
 * READS (new, read-only module) — mounted at /api/v2/travel-data
 *   Allowed: agency owners (org_admin), platform admins. Everyone else gets 403.
 *   Every JSON response is wrapped by the server as { success: true, message, data: <T> }; the `T` below is `data`.
 *   Usage counts are scoped to the viewer: an agency viewer sees its own agency only (transactions.org_id);
 *   a platform admin who is not impersonating sees platform totals. `TravelUsageScope` says which one was used.
 *
 *   GET  /overview                          -> TravelOverview
 *   GET  /places?countryId=<uuid>           -> TravelPlacesResponse   (destinations -> resorts under one country)
 *   GET  /resorts/:id/hotels?search&page&pageSize   -> TravelPage<TravelHotelRow>
 *   GET  /hotels?filter&search&countryId&page&pageSize -> TravelPage<TravelHotelRow>
 *   GET  /search?q=<text>                   -> TravelSearchHit[]      (max 25, mixed levels)
 *   GET  /types/:kind                       -> TravelTypeRow[]        (kind = board-basis | room-types | package-types)
 *   GET  /usage/:level/:id                  -> TravelUsageDetail      (level = country | destination | resort | hotel | board-basis | room-types | package-types)
 *   GET  /export.csv                        -> text/csv attachment    (PLATFORM ADMIN only)
 *   POST /import                            -> TravelImportResult     (PLATFORM ADMIN only; body TravelImportRequest)
 *
 * WRITES (existing settings modules, Super Admin only except the everyday quick-adds) — /api/v2/settings/<entity>
 *   /countries, /destinations, /resorts, /accommodations, /board-basis, /room-types, /package-types
 *   POST   /<entity>        create  (quick-add roles may only send the *QuickAddPayload fields)
 *   PATCH  /<entity>/:id    partial update (body schemas are .strict(): an unknown key is a 400)
 *   DELETE /<entity>/:id    204 on success, 409 with TravelInUseError when the row is in use
 *   GET    /<entity>/:id    the row; destinations also carry `airport_ids`, accommodations `board_basis_ids` and `room_type_ids`.
 *   Link lists (airport_ids, board_basis_ids, room_type_ids) are REPLACED, not merged, in one transaction. Send the
 *   full list you want; omit the key to leave the links alone; send [] to clear.
 *   Relation ids may be sent as "" or null to clear them.
 *
 * Hiding: `is_active: false` hides a row from the agents' pickers (quote / booking / enquiry forms) and, for a
 * country, destination or resort, everything under it. Hidden rows are still returned by every read here, flagged
 * `isActive: false`. The agents' pickers (/api/v2/lookup/*) accept `?ids=a,b` to return requested rows even when hidden.
 */

// ── Shared ────────────────────────────────────────────────────────────────────

export type TravelPlaceLevel = 'country' | 'destination' | 'resort' | 'hotel';
export type TravelTypeKind = 'board-basis' | 'room-types' | 'package-types';
export type TravelUsageLevel = TravelPlaceLevel | TravelTypeKind;

export const TRAVEL_TYPE_KINDS: readonly TravelTypeKind[] = ['board-basis', 'room-types', 'package-types'];
export const TRAVEL_USAGE_LEVELS: readonly TravelUsageLevel[] = ['country', 'destination', 'resort', 'hotel', ...TRAVEL_TYPE_KINDS];

/** 'agency' = counts for the viewer's own agency only; 'platform' = every agency (platform admin). */
export type TravelUsageScope = 'agency' | 'platform';

/** How many distinct quotes / bookings / enquiries reference the item (itself or anything under it). */
export interface TravelUsageCounts {
  quotes: number;
  bookings: number;
  enquiries: number;
}

export interface TravelPage<T> {
  rows: T[];
  total: number;
  page: number;
  pageSize: number;
}

// ── Reads ─────────────────────────────────────────────────────────────────────

export interface TravelCountryRow {
  id: string;
  name: string;
  /** country_code, e.g. "ES". */
  code: string | null;
  /** Currency code, e.g. "EUR". */
  currency: string | null;
  /** Free-text passport / entry rule. */
  passportRule: string | null;
  isActive: boolean;
  destinationCount: number;
  resortCount: number;
  hotelCount: number;
  /** Hotels under it with no stars, no board type or no room type. */
  hotelsMissingDetails: number;
  airportCount: number;
  usage: TravelUsageCounts;
}

export interface TravelOverview {
  scope: TravelUsageScope;
  totals: {
    countries: number;
    destinations: number;
    resorts: number;
    hotels: number;
    /** Hidden items of any level (is_active = false). */
    hidden: number;
    hotelsWithoutStars: number;
    hotelsWithoutBoards: number;
    hotelsWithoutRooms: number;
    /** Hotels missing a star rating, a board type or a room type (any of the three). */
    hotelsMissingDetails: number;
    /** Hidden items per place level (the count tiles). */
    hiddenByLevel: { countries: number; destinations: number; resorts: number; hotels: number };
  };
  countries: TravelCountryRow[];
  /** Counts of the type lists (board basis, room types, package types). */
  types: Record<TravelTypeKind, number>;
}

export interface TravelAirportRef {
  id: string;
  code: string;
  name: string;
}

export interface TravelResortRow {
  id: string;
  name: string;
  destinationId: string | null;
  transferMinutes: number | null;
  isActive: boolean;
  hotelCount: number;
  /** Hotels under it with no stars, no board type or no room type. */
  hotelsMissingDetails: number;
  usage: TravelUsageCounts;
}

export interface TravelDestinationNode {
  id: string;
  name: string;
  /** Free-text type, e.g. "Beach". */
  type: string | null;
  countryId: string | null;
  isActive: boolean;
  airports: TravelAirportRef[];
  resortCount: number;
  hotelCount: number;
  /** Hotels under it with no stars, no board type or no room type. */
  hotelsMissingDetails: number;
  usage: TravelUsageCounts;
  resorts: TravelResortRow[];
}

export interface TravelPlacesResponse {
  scope: TravelUsageScope;
  countryId: string;
  destinations: TravelDestinationNode[];
}

export interface TravelHotelRow {
  id: string;
  name: string;
  description: string | null;
  /** 1 to 5, or null when not set. */
  starRating: number | null;
  isActive: boolean;
  accommodationTypeId: string | null;
  accommodationTypeName: string | null;
  resortId: string | null;
  resortName: string | null;
  destinationId: string | null;
  destinationName: string | null;
  countryId: string | null;
  countryName: string | null;
  /** Offered board basis / room type ids (the hotel's ticks). */
  boardBasisIds: string[];
  roomTypeIds: string[];
  usage: TravelUsageCounts;
}

/**
 * missing = no stars OR no boards OR no rooms; five = 5 star; unused = never on a quote, booking or enquiry
 * (within the viewer's scope: an agency viewer counts its own agency only).
 */
export type TravelHotelFilter = 'all' | 'hidden' | 'no_stars' | 'no_boards' | 'no_rooms' | 'missing' | 'five' | 'unused';
export const TRAVEL_HOTEL_FILTERS: readonly TravelHotelFilter[] = ['all', 'hidden', 'no_stars', 'no_boards', 'no_rooms', 'missing', 'five', 'unused'];

export interface TravelSearchHit {
  level: TravelPlaceLevel;
  id: string;
  name: string;
  isActive: boolean;
  /** Parents for context, e.g. "Spain > Costa Blanca". Empty for countries. */
  countryId: string | null;
  countryName: string | null;
  destinationId: string | null;
  destinationName: string | null;
  resortId: string | null;
  resortName: string | null;
}

export interface TravelTypeRow {
  id: string;
  kind: TravelTypeKind;
  name: string;
  code: string | null;
  description: string | null;
  isActive: boolean;
  /** Hotels that tick this board basis / room type. Always 0 for package types. */
  hotelCount: number;
  usage: TravelUsageCounts;
}

/** Items directly under the one asked about. Only the keys that apply to the level are present. */
export interface TravelChildren {
  destinations?: number;
  /** Airports whose country is this country. */
  airports?: number;
  resorts?: number;
  hotels?: number;
}

export interface TravelUsageDetail {
  level: TravelUsageLevel;
  id: string;
  name: string;
  scope: TravelUsageScope;
  usage: TravelUsageCounts;
  children: TravelChildren;
  /** Board basis / room type only: hotels that tick it. */
  hotelsTicking?: number;
}

// ── Export / import (platform admin) ──────────────────────────────────────────

/** CSV columns, in order. One row per hotel; places without hotels get a row with the hotel columns empty. */
export const TRAVEL_CSV_COLUMNS = [
  'country',
  'country_code',
  'currency',
  'destination',
  'destination_type',
  'resort',
  'transfer_minutes',
  'hotel',
  'star_rating',
] as const;
export type TravelCsvColumn = (typeof TRAVEL_CSV_COLUMNS)[number];

export interface TravelImportRequest {
  /** The whole CSV text (header row required; columns as TRAVEL_CSV_COLUMNS, extra columns ignored). */
  csv: string;
  /** false = preview only, nothing is written. true = write the 'add' rows. */
  commit: boolean;
}

export type TravelImportAction =
  /** The row adds at least one new place or hotel. */
  | 'add'
  /** Everything on the row already exists. Imports never edit or delete. */
  | 'exists'
  | 'error';

export interface TravelImportRowResult {
  /** 1-based line number in the CSV, header = line 1. */
  line: number;
  action: TravelImportAction;
  /** What this row would add / added, e.g. ["country", "destination", "hotel"]. */
  adds: TravelPlaceLevel[];
  /** Why the row is an error, or why a name was left alone. */
  message: string | null;
}

export interface TravelImportResult {
  committed: boolean;
  rows: TravelImportRowResult[];
  summary: {
    rows: number;
    errors: number;
    exists: number;
    added: Record<TravelPlaceLevel, number>;
  };
}

// ── Writes: payloads ──────────────────────────────────────────────────────────

/** Relation ids may be "" or null to clear them. */
type MaybeId = string | null;

export interface CountryQuickAddPayload {
  country_name: string;
  country_code?: string | null;
}
export interface CountryWritePayload extends CountryQuickAddPayload {
  /** e.g. "EUR". */
  currency?: string | null;
  passport_rule?: string | null;
  is_active?: boolean;
}

export interface DestinationQuickAddPayload {
  name: string;
  type?: string | null;
  country_id?: MaybeId;
}
export interface DestinationWritePayload extends DestinationQuickAddPayload {
  is_active?: boolean;
  /** Replaces the destination's airports (existing airport ids). */
  airport_ids?: string[];
}

export interface ResortQuickAddPayload {
  name: string;
  destination_id?: MaybeId;
}
export interface ResortWritePayload extends ResortQuickAddPayload {
  /** 0 to 1440, or null. */
  transfer_minutes?: number | null;
  is_active?: boolean;
}

export interface AccommodationQuickAddPayload {
  name: string;
  resorts_id?: MaybeId;
  type_id?: MaybeId;
  description?: string | null;
}
export interface AccommodationWritePayload extends AccommodationQuickAddPayload {
  /** 1 to 5, or null. */
  star_rating?: number | null;
  is_active?: boolean;
  /** Replace the boards / rooms the hotel offers. */
  board_basis_ids?: string[];
  room_type_ids?: string[];
}

export interface BoardBasisQuickAddPayload {
  type: string;
}
export interface BoardBasisWritePayload extends BoardBasisQuickAddPayload {
  code?: string | null;
  description?: string | null;
  is_active?: boolean;
}

export interface RoomTypeQuickAddPayload {
  name: string;
}
export interface RoomTypeWritePayload extends RoomTypeQuickAddPayload {
  code?: string | null;
  description?: string | null;
  is_active?: boolean;
}

/** Package types have no quick-add: Super Admin only. */
export interface PackageTypeWritePayload {
  name: string;
  code?: string | null;
  description?: string | null;
  is_active?: boolean;
}

/** PATCH bodies are the write payloads with every key optional. */
export type TravelPatch<T> = Partial<T>;

/** What GET/POST/PATCH /settings/destinations/:id return in addition to the row columns. */
export interface DestinationLinks {
  airport_ids: string[];
}
/** What GET/POST/PATCH /settings/accommodations/:id return in addition to the row columns. */
export interface AccommodationLinks {
  board_basis_ids: string[];
  room_type_ids: string[];
}

// ── Writes: the 409 "in use" error ────────────────────────────────────────────

export const TRAVEL_IN_USE_CODE = 'IN_USE';

/**
 * Body of DELETE /settings/<entity>/:id when the row cannot be removed (HTTP 409).
 * `usage` is the PLATFORM total (delete is a Super Admin action), `children` lists what sits under the row,
 * `hotelsTicking` is set for board basis / room types ticked by hotels (it blocks deletion, like usage does).
 */
export interface TravelInUseError {
  success: false;
  message: string;
  code: typeof TRAVEL_IN_USE_CODE;
  inUse: true;
  children: TravelChildren;
  usage: TravelUsageCounts;
  hotelsTicking?: number;
  /**
   * Rows that reference the item but belong to no quote / booking / enquiry (orphaned link rows) or that appeared
   * while the delete ran. Present only when it explains the block.
   */
  references?: number;
}

export const TRAVEL_HIDDEN_CODE = 'TRAVEL_HIDDEN';

/**
 * Body of a quick-add POST (quote / booking / enquiry forms) when the name matches an item the Super Admin hid, or
 * one under a hidden country / destination / resort (HTTP 409). Nothing is created: the form must leave the field
 * blank and show `message` (e.g. "Costa is hidden by Super Admin and can't be used").
 */
export interface TravelHiddenError {
  success: false;
  message: string;
  code: typeof TRAVEL_HIDDEN_CODE;
}
