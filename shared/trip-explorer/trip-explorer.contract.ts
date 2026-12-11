// Trip Explorer (replaces Opportunities): the frozen contract between server/v2/modules/trip-explorer and
// client/src/features/trip-explorer. One row per deal at its CURRENT stage (as the Pipeline does), never one per stage.
// Statuses are the STORED ones only (owner decision, 11 Dec): nothing is inferred from dates or payment ticks.

export const TRIP_KINDS = ["enquiry", "quote", "booking"] as const;
export type TripKind = (typeof TRIP_KINDS)[number];

/** Stored status values per kind, in display order. */
export const TRIP_STATUSES = {
  enquiry: ["NEW_LEAD", "ACTIVE", "LOST", "INACTIVE", "EXPIRED"],
  quote: ["quoted", "in_play", "lost", "archived"],
  booking: ["BOOKED", "LOST"],
} as const satisfies Record<TripKind, readonly string[]>;

/** A status is always sent as "<kind>:<stored value>" so "LOST" on a booking and on an enquiry never collide. */
export type TripStatusKey = `${TripKind}:${string}`;

export const TRIP_STATUS_LABELS: Record<string, string> = {
  "enquiry:NEW_LEAD": "New",
  "enquiry:ACTIVE": "Active",
  "enquiry:LOST": "Lost",
  "enquiry:INACTIVE": "Inactive",
  "enquiry:EXPIRED": "Expired",
  "quote:quoted": "Quoted",
  "quote:in_play": "In play",
  "quote:lost": "Lost",
  "quote:archived": "Archived",
  "booking:BOOKED": "Booked",
  "booking:LOST": "Lost",
};

export const TRIP_SOURCES = ["SHOP", "FACEBOOK", "WHATSAPP", "INSTAGRAM", "PHONE_ENQUIRY"] as const;
export type TripSource = (typeof TRIP_SOURCES)[number];
export const TRIP_SOURCE_LABELS: Record<TripSource, string> = {
  SHOP: "Shop",
  FACEBOOK: "Facebook",
  WHATSAPP: "WhatsApp",
  INSTAGRAM: "Instagram",
  PHONE_ENQUIRY: "Phone",
};

export const TRIP_TRAVEL_WINDOWS = ["any", "next30", "next90", "nextYear", "past"] as const;
export type TripTravelWindow = (typeof TRIP_TRAVEL_WINDOWS)[number];
export const TRIP_CREATED_WINDOWS = ["any", "today", "last7", "thisMonth", "last90"] as const;
export type TripCreatedWindow = (typeof TRIP_CREATED_WINDOWS)[number];
export const TRIP_GUEST_BANDS = ["any", "1-2", "3-4", "5+"] as const;
export type TripGuestBand = (typeof TRIP_GUEST_BANDS)[number];

export const TRIP_SORT_KEYS = [
  "client", "title", "status", "travel", "guests", "price", "profit", "created", "kind", "agent", "source", "margin",
] as const;
export type TripSortKey = (typeof TRIP_SORT_KEYS)[number];
export const TRIP_GROUP_KEYS = ["none", "status", "kind", "agent", "month", "destination"] as const;
export type TripGroupKey = (typeof TRIP_GROUP_KEYS)[number];

export const TRIP_LIMITS = {
  pageSize: 15,
  maxPageSize: 100,
  cardsPageSize: 30,
  boardItemsPerColumn: 6,
  calendarItemsPerMonth: 4,
  calendarMonths: 12,
  chartBars: 10,
  destinationBars: 8,
  exportMaxRows: 5000,
  bulkReassignMax: 100,
  savedViewsMax: 20,
  savedViewNameMax: 40,
  searchMax: 80,
} as const;

/** Every filter. All windows are UK days (Europe/London). Arrays are OR within a field, AND across fields. */
export interface TripFilters {
  kind: TripKind | "all";
  statuses: TripStatusKey[];
  agentIds: string[];
  travel: TripTravelWindow;
  created: TripCreatedWindow;
  guests: TripGuestBand;
  /** Destination names, exactly as returned by options.destinations. */
  destinations: string[];
  sources: TripSource[];
  /** Whole pounds, inclusive. Null = no bound. Compared with `price`. */
  priceMin: number | null;
  priceMax: number | null;
  q: string;
}

export const EMPTY_TRIP_FILTERS: TripFilters = {
  kind: "all", statuses: [], agentIds: [], travel: "any", created: "any", guests: "any",
  destinations: [], sources: [], priceMin: null, priceMax: null, q: "",
};

export interface TripRow {
  /** "<kind>:<row id>", unique across kinds. */
  id: string;
  kind: TripKind;
  /** enquiry id, quote id or booking id. */
  entityId: string;
  transactionId: string;
  clientId: string | null;
  clientName: string;
  title: string;
  /** Booking reference (HAY-...), bookings only. */
  reference: string | null;
  destination: string | null;
  status: TripStatusKey;
  /** yyyy-mm-dd, null when an enquiry has no date. */
  travelDate: string | null;
  nights: number | null;
  adults: number;
  children: number;
  infants: number;
  /** adults + children + infants. */
  guests: number;
  /** Pounds. Quote/booking: the Pipeline value formula. Enquiry: its budget (null when none). */
  price: number | null;
  /** Pounds. Quote/booking: the Pipeline profit formula. Enquiry: always null. */
  profit: number | null;
  /** ISO timestamp. */
  createdAt: string;
  agentId: string | null;
  agentName: string | null;
  source: TripSource | null;
}

export interface TripTotals {
  count: number;
  /** Sum of non-null prices. */
  price: number;
  /** Sum of non-null profits. */
  profit: number;
  guests: number;
  /** Rows with a non-null price (the divisor of an average price). */
  pricedCount: number;
}

export interface TripItemsResponse {
  items: TripRow[];
  total: number;
  page: number;
  pageSize: number;
}

export interface TripGroup extends TripTotals {
  /** Stable key (status key, kind, agent id, yyyy-mm, destination name or ""). */
  key: string;
  label: string;
}

export interface TripBar {
  key: string;
  label: string;
  value: number;
}

/** Everything the page needs besides the rows, computed over the WHOLE filtered set (never just one page). */
export interface TripSummaryResponse {
  /** Per section tile, with every filter applied EXCEPT `kind` and `statuses`. */
  sections: Record<TripKind | "all", TripTotals>;
  /** The filtered set (all filters applied). */
  totals: TripTotals;
  /** Groups for the requested groupBy, in display order; [] when groupBy is "none". */
  groups: TripGroup[];
  charts: {
    countByStatus: TripBar[];
    profitByAgent: TripBar[];
    priceByTravelMonth: TripBar[];
    priceByDestination: TripBar[];
  };
}

export interface TripBoardColumn extends TripTotals {
  key: string;
  label: string;
  kind: TripKind | null;
  items: TripRow[];
}
/** kind = "all": one column per kind. Otherwise one column per stored status of that kind. */
export interface TripBoardResponse {
  columns: TripBoardColumn[];
}

export interface TripCalendarMonth extends TripTotals {
  /** yyyy-mm, starting at the current UK month. */
  month: string;
  items: TripRow[];
}
export interface TripCalendarResponse {
  months: TripCalendarMonth[];
}

export interface TripOptionsResponse {
  /** Agents the caller may filter by and reassign to (their scope). One entry = no agent filter shown. */
  agents: Array<{ id: string; name: string }>;
  /** Destination names present in the caller's scope, most used first. */
  destinations: string[];
  canReassign: boolean;
}

export interface TripSavedView {
  id: string;
  name: string;
  filters: TripFilters;
  createdAt: string;
}

export interface TripBulkReassignInput {
  transactionIds: string[];
  agentId: string;
}
export interface TripBulkReassignResult {
  moved: number;
  failed: Array<{ transactionId: string; reason: string }>;
}

/** Response headers of /export: data rows written, and "1" when the exportMaxRows cap cut the result. */
export const TRIP_EXPORT_HEADERS = { rows: "x-trip-rows", truncated: "x-trip-truncated" } as const;

/** Columns the CSV may contain, in this order when requested. */
export const TRIP_EXPORT_COLUMNS = [
  "client", "title", "status", "travel", "guests", "price", "profit", "created", "kind", "agent", "source", "margin",
] as const;
export type TripExportColumn = (typeof TRIP_EXPORT_COLUMNS)[number];

/**
 * Endpoints (all under /api/v2/trip-explorer, staff roles only, same scope as the old Opportunities lists):
 *   GET    /items     ?<filters>&sort=<TripSortKey>&dir=asc|desc&groupBy=<TripGroupKey>&page=1&pageSize=15 -> TripItemsResponse
 *                     (with groupBy != none rows are ordered by group first, in the same order as summary.groups)
 *   GET    /summary   ?<filters>&groupBy=                                   -> TripSummaryResponse
 *   GET    /board     ?<filters>                                            -> TripBoardResponse
 *   GET    /calendar  ?<filters>                                            -> TripCalendarResponse
 *   GET    /options                                                          -> TripOptionsResponse
 *   GET    /export    ?<filters>&sort=&dir=&columns=a,b,c[&ids=id1,id2]     -> text/csv attachment (ids = TripRow.id)
 *   POST   /export    { filters, sort, dir, columns, ids }                  -> same CSV. Used by the client whenever rows are
 *                     ticked, so a long selection never hits a URL limit. With a non-empty `ids` the filters are IGNORED
 *                     (scope still applies). Both forms answer with the headers TRIP_EXPORT_HEADERS (rows written, cap hit).
 *   GET    /views                                                            -> TripSavedView[]
 *   POST   /views     { name, filters }                                     -> TripSavedView (201)
 *   DELETE /views/:id                                                        -> 204
 *   POST   /reassign  TripBulkReassignInput                                 -> TripBulkReassignResult (admins + shop managers)
 * Filters in the query string: kind, statuses (comma list), agentIds (comma list), travel, created, guests,
 * destinations (repeatable `destinations=` param), sources (comma list), priceMin, priceMax, q.
 */
export const TRIP_EXPLORER_BASE = "/api/v2/trip-explorer";
