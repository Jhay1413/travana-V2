// Departures and balances lists: the contract between server/v2/modules/departures (paged tickets / balances /
// facets endpoints) and client/src/features/departures. The row itself stays in each side's own DepartureRow type.

export const TICKET_SHOWS = ["todo", "done", "all"] as const;
export type TicketShow = (typeof TICKET_SHOWS)[number];

export const BALANCE_SHOWS = ["unpaid", "paid", "all"] as const;
export type BalanceShow = (typeof BALANCE_SHOWS)[number];

export const DEFAULT_TICKET_SHOW: TicketShow = "todo";
export const DEFAULT_BALANCE_SHOW: BalanceShow = "unpaid";

export const DEPARTURE_LIST_LIMITS = {
  pageSize: 25,
  maxPageSize: 100,
  maxPage: 100_000,
  /** Longest search text, after trimming. */
  maxQuery: 80,
  /** Longest operator / supplier name accepted in a filter. */
  maxName: 200,
} as const;

/** One page of a list: `total` is the size of the whole filtered set. */
export interface PagedDepartures<Row> {
  rows: Row[];
  total: number;
  page: number;
  pageSize: number;
}

export interface TicketCounts {
  total: number;
  done: number;
  todo: number;
  /** Not complete and no passport info. */
  noPassport: number;
  /** Not complete and leaving within 3 days (London). */
  leavingSoon: number;
}

export interface BalanceCounts {
  total: number;
  paid: number;
  unpaid: number;
  /** Not paid and balance due now. */
  dueNow: number;
  /** Not paid and the final-balance date has not arrived. */
  notDueYet: number;
}

/**
 * Everything the page shows around the lists, over the WHOLE scope (upcoming live bookings of the organisation or the
 * chosen shop): never narrowed by search, Show, a dropdown or the page.
 */
export interface DepartureFacets {
  ticketCounts: TicketCounts;
  balanceCounts: BalanceCounts;
  /** Distinct tour operator names, sorted. */
  operators: string[];
  /** Distinct supplier (main tour operator) names, sorted. */
  suppliers: string[];
}
