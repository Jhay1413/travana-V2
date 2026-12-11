import type {
  TripExportColumn,
  TripFilters,
  TripGroupKey,
  TripKind,
  TripSortKey,
  TripSource,
  TripStatusKey,
} from "@shared/trip-explorer/trip-explorer.contract";

export type SortDir = "asc" | "desc";

/** Inclusive Europe/London calendar days (yyyy-mm-dd) a filter window resolved to. Null = no bound. */
export interface TripDateBounds {
  travelFrom: string | null;
  travelTo: string | null;
  createdFrom: string | null;
  createdTo: string | null;
}

/** Filters as the repository sees them: the contract filters plus their date windows already resolved by the service. */
export interface TripQuery {
  filters: TripFilters;
  bounds: TripDateBounds;
}

export interface TripSort {
  sort: TripSortKey;
  dir: SortDir;
}

/** One row of the shared source, exactly as it leaves the database. */
export interface TripRowRaw {
  id: string;
  kind: TripKind;
  entityId: string;
  transactionId: string;
  clientId: string | null;
  clientName: string;
  title: string;
  reference: string | null;
  destination: string | null;
  status: TripStatusKey;
  travelDate: string | null;
  nights: number | null;
  adults: number;
  children: number;
  infants: number;
  guests: number;
  price: number | null;
  profit: number | null;
  createdAt: Date;
  agentId: string | null;
  agentName: string | null;
  source: TripSource | null;
}

export interface TripTotalsRaw {
  count: number;
  price: number;
  profit: number;
  guests: number;
  pricedCount: number;
}

export interface TripGroupRaw extends TripTotalsRaw {
  key: string;
  label: string;
}

export interface TripBarRaw {
  key: string;
  label: string;
  value: number;
}

export interface TripSummaryRaw {
  /** Per kind, every filter except kind and statuses. */
  sections: Record<TripKind, TripTotalsRaw>;
  totals: TripTotalsRaw;
  groups: TripGroupRaw[];
  countByStatus: TripBarRaw[];
  profitByAgent: TripBarRaw[];
  priceByTravelMonth: TripBarRaw[];
  priceByDestination: TripBarRaw[];
}

export interface TripBoardColumnRaw extends TripTotalsRaw {
  key: string;
  items: TripRowRaw[];
}

export interface TripCalendarMonthRaw extends TripTotalsRaw {
  month: string;
  items: TripRowRaw[];
}

export interface TripViewRow {
  id: string;
  name: string;
  filters: Record<string, unknown>;
  createdAt: Date;
}

export interface ParsedItemsQuery {
  filters: TripFilters;
  sort: TripSortKey;
  dir: SortDir;
  groupBy: TripGroupKey;
  page: number;
  pageSize: number;
}

export interface ParsedSummaryQuery {
  filters: TripFilters;
  groupBy: TripGroupKey;
}

export interface ParsedExportQuery {
  filters: TripFilters;
  sort: TripSortKey;
  dir: SortDir;
  columns: TripExportColumn[];
  ids: string[];
}
