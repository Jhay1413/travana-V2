import type { BalanceCounts, TicketCounts, TicketShow } from "@shared/departures/departures-list.contract";

export interface DepartureChecks {
  checkIn: boolean;
  ticketsInHouse: boolean;
  passportInfo: boolean;
  ticketsPickUp: boolean;
  completed: boolean;
  fullyPaid: boolean;
}

export type DepartureCheckKey = keyof DepartureChecks;

export interface DepartureLastChange {
  by: string | null;
  byName: string | null;
  /** ISO instant. */
  at: string;
  what: string;
}

export interface DepartureRow {
  bookingId: string;
  transactionId: string;
  clientId: string;
  clientName: string;
  /** Same as clientName: the booking has no separate lead passenger. */
  leadPassenger: string;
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
  /** Final-balance date (YYYY-MM-DD): travel date minus the main operator's balance-due weeks (14 when unknown). */
  finalBalanceDate: string;
  /** The due date in force (YYYY-MM-DD): a date staff moved on Balances, else finalBalanceDate. */
  effectiveDue: string;
  /** How a paid booking got there (payments reach the total, or the old tick); null when it is not paid in full. */
  paidVia: "payments" | "tick" | null;
  /** Not paid in full AND a total above 0; false for a booking with no price. */
  owing: boolean;
  /**
   * Balance due now: owing (not paid in full, and a price above 0) (checks.fullyPaid is the DERIVED rule, see balances.sql), not departed, and
   * London today is on or after effectiveDue. The same rule as the dashboard's Balances to collect card (math.isDueOn).
   */
  dueNow: boolean;
  /** Only on the answer to a tick: a plain sentence when the data keeps a step done after an untick. */
  notice?: string;
}

/** Counts over bookings travelling from today up to and including today + days (London). */
export interface DepartureSummary {
  days: number;
  upcoming: number;
  notCompleted: number;
  passportMissing: number;
  /** Not completed and leaving within 3 days. */
  leavingSoonNotCompleted: number;
  /** Balance due now (not paid, on or past the final-balance date) among the departures in the window. */
  notPaid: number;
  /** Balance due now and leaving within 7 days. */
  notPaidSoon: number;
  /** Adults + children + infants across the departures in the window. */
  travellers: number;
  /** Outstanding items in the window: balance due now + tickets not in house + passport info missing. */
  missingBeforeTravel: number;
  missingBreakdown: { notPaid: number; ticketsNotIn: number; passportMissing: number };
  /**
   * The due set, by London departure date: upcoming live bookings not ticked fully paid that are on or past their
   * final-balance date (travel date minus the main operator's balance-due weeks, 14 when unknown). Feeds the
   * dashboard's Balances to collect card and the alert tiles, so they cannot disagree.
   */
  balancesDueByDeparture: NotPaidByDeparture;
}

export interface NotPaidByDeparture {
  /** 0-7 days from today. */
  within7Days: number;
  /** 8-14 days from today. */
  days8to14: number;
  /** 15+ days away but still in the current London calendar month. */
  laterThisMonth: number;
  /** 15+ days away and in a later month. */
  afterThisMonth: number;
  total: number;
}

/** Who may see departures: always an organisation, optionally narrowed to one branch. */
export interface DepartureAccess {
  orgId: string;
  branchId: string | null;
}

/** What the list query reads. `fromYmd` null = no lower date bound; `toExclYmd` null = open-ended. */
export interface DepartureFilter extends DepartureAccess {
  fromYmd: string | null;
  toExclYmd: string | null;
  bookingId?: string;
  /** Cap on rows returned by the list query (after the travel-date ordering). */
  limit?: number;
}

interface PageFilterBase extends DepartureAccess {
  /** London today (YYYY-MM-DD): lists hold bookings travelling today or later; due-now is judged against it. */
  todayYmd: string;
  /** Trimmed search text; null = none. */
  q: string | null;
  limit: number;
  offset: number;
}

export interface TicketsPageFilter extends PageFilterBase {
  show: TicketShow;
  /** Exact operator name; null = all. */
  operator: string | null;
}

interface PageInputBase {
  branchId?: string;
  q?: string;
  page?: number;
  pageSize?: number;
}

/** What the controller hands the service for the Tickets page (defaults are applied by the service). */
export interface TicketsPageInput extends PageInputBase {
  show?: TicketShow;
  operator?: string;
}

/** One page as the database returns it, with the size of the whole filtered set. */
export interface RawPage {
  rows: DepartureRawRow[];
  total: number;
}

/** The counts of the whole scope, and the distinct operator names (unsorted), as the database returns them. */
export interface FacetsRaw {
  ticketCounts: TicketCounts;
  balanceCounts: BalanceCounts;
  operatorNames: string[];
}

/** An upcoming booking that is not paid in full, with the due date in force (a moved date, else operator weeks). */
export interface BalanceCandidate {
  travelDate: string;
  effectiveDue: string;
}

/** One list-query row as the database returns it. */
export interface DepartureRawRow {
  bookingId: string;
  transactionId: string;
  clientId: string;
  firstName: string;
  surename: string;
  travelDate: string;
  nights: number | null;
  travellers: number;
  title: string | null;
  destination: string | null;
  operatorName: string | null;
  operatorLogoUrl: string | null;
  haysRef: string;
  supplierRef: string;
  checkIn: boolean | null;
  ticketsInHouse: boolean | null;
  passportInfo: boolean | null;
  ticketsPickUp: boolean | null;
  completed: boolean | null;
  /** The DERIVED paid-in-full rule (payments reach the total, or the old tick counts), not the raw tick. */
  fullyPaid: boolean | null;
  lastChangeBy: string | null;
  lastChangeByName: string | null;
  lastChangeAt: Date | null;
  lastChangeWhat: string | null;
  /** Main operator's balance-due weeks for this org; null = no operator or no org_tour_operator row. */
  balanceDueWeeks: number | null;
  /** The due date in force, YYYY-MM-DD. */
  effectiveDue: string;
  paidVia: string | null;
  /** Not paid in full AND a total above 0. A booking with no price is never owing (Balances shows "No price set"). */
  owing: boolean;
}

/** The stored checks row after an upsert. */
export interface StoredChecks extends DepartureChecks {
  lastChangeBy: string | null;
  lastChangeByName: string | null;
  lastChangeAt: Date | null;
  lastChangeWhat: string | null;
}

export interface CheckStamp {
  by: string | null;
  byName: string | null;
  at: Date;
  what: string;
}

/** The full stored checks row, including how each derived tick was set and the pick-up details. */
export interface ChecksState extends DepartureChecks {
  /** True = the tick was set by derivation rather than by a person. */
  passportInfoAuto: boolean;
  ticketsInHouseAuto: boolean;
  checkInAuto: boolean;
  /** in_shop | emailed | posted, or null when not recorded. */
  ticketsPickUpMethod: "in_shop" | "emailed" | "posted" | null;
  ticketsPickUpBy: string | null;
  ticketsPickUpByName: string | null;
  ticketsPickUpAt: Date | null;
  lastChangeBy: string | null;
  lastChangeByName: string | null;
  lastChangeAt: Date | null;
  lastChangeWhat: string | null;
}

/** What a write may change on the checks row (the stamp is passed separately). */
export type ChecksPatch = Partial<Omit<ChecksState, "lastChangeBy" | "lastChangeByName" | "lastChangeAt" | "lastChangeWhat">>;
