import type {
  BalanceCounts,
  BalanceShow,
  DepartureFacets,
  PagedDepartures,
  TicketCounts,
  TicketShow,
} from "@shared/departures/departures-list.contract";

// HTTP contract of /api/v2/departures (mirrors server/v2/modules/departures).
export interface DepartureChecks {
  checkIn: boolean;
  ticketsInHouse: boolean;
  passportInfo: boolean;
  ticketsPickUp: boolean;
  completed: boolean;
  fullyPaid: boolean;
}

export interface DepartureLastChange {
  by: string | null;
  byName: string | null;
  /** ISO instant */
  at: string;
  what: string;
}

export interface DepartureRow {
  bookingId: string;
  transactionId: string;
  clientId: string;
  clientName: string;
  /** Same as clientName. */
  leadPassenger: string;
  /** YYYY-MM-DD */
  travelDate: string;
  nights: number | null;
  /** Adults + children + infants on the booking. */
  travellers: number;
  title: string | null;
  destination: string | null;
  operatorName: string | null;
  operatorLogoUrl: string | null;
  haysRef: string;
  supplierRef: string;
  checks: DepartureChecks;
  lastChange: DepartureLastChange | null;
  /** YYYY-MM-DD: travel date minus the main operator's balance-due weeks (14 when unknown). Computed by the server. */
  finalBalanceDate: string;
  /** Balance due now: not ticked paid, not departed, on or past finalBalanceDate. Computed by the server. */
  dueNow: boolean;
  /** Only on a tick answer: why a tick did not change what the person asked for (e.g. "Still done: boarding passes are in for everyone"). */
  notice?: string;
}

export type DepartureCheckKey = keyof DepartureChecks;

export interface DepartureSummary {
  days: number;
  upcoming: number;
  notCompleted: number;
  passportMissing: number;
  leavingSoonNotCompleted: number;
  notPaid: number;
  notPaidSoon: number;
  /** Adults + children + infants across the departures in the window. */
  travellers: number;
  /** Outstanding items in the window: not fully paid + tickets not in house + passport info missing. */
  missingBeforeTravel: number;
  missingBreakdown: { notPaid: number; ticketsNotIn: number; passportMissing: number };
  /** "Balances to collect": not paid, not departed, and on or past the final-balance date (travel date minus the operator's weeks, 14 default). */
  balancesDueByDeparture: NotPaidByDeparture;
}

export interface NotPaidByDeparture {
  within7Days: number;
  days8to14: number;
  laterThisMonth: number;
  afterThisMonth: number;
  total: number;
}

export interface DepartureListParams {
  /** YYYY-MM-DD, inclusive. Omit for today (London). */
  from?: string;
  /** YYYY-MM-DD, exclusive. */
  to?: string;
  /** Narrow to one branch (admin dashboard branch picker). */
  branchId?: string;
  /** Keep only the soonest N departures (server caps at 50). */
  limit?: number;
}

export type DeparturesTab = "tickets" | "balances";

export type { BalanceCounts, BalanceShow, DepartureFacets, TicketCounts, TicketShow };
export type DeparturePage = PagedDepartures<DepartureRow>;

/** What the Tickets list asks for. `operator` is a name or "all"; `q` is what is typed (trimmed before sending). */
export interface TicketsPageParams {
  branchId?: string;
  show: TicketShow;
  q: string;
  operator: string;
  page: number;
}

/** What the Balances list asks for. `supplier` is a name or "all". */
export interface BalancesPageParams {
  branchId?: string;
  show: BalanceShow;
  q: string;
  supplier: string;
  page: number;
}
