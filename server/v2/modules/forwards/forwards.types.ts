/** Shared by the service, controller and the client (mirror these types). */

/** Commission is paid this many days before the travel date, for every tour operator. */
export const FORWARD_LEAD_DAYS = 56;

/** Months shown, starting with the current London month. */
export const FORWARD_MONTHS = 12;

export interface ForwardMonthRow {
  /** Payment month, YYYY-MM (London). */
  month: string;
  /** First day of the month + 56 days: earliest travel date that pays in this month. */
  travelFrom: string;
  /** Last day of the month + 56 days: latest travel date that pays in this month. */
  travelTo: string;
  bookings: number;
  /** Booking sales price + active upsell sales. */
  sales: number;
  /** Booking commission (package + line items) + active upsell commission. */
  commission: number;
  /** Commission on bookings whose balance is ticked fully paid. */
  commissionPaid: number;
  /** commission - commissionPaid. */
  commissionUnpaid: number;
  bookingsUnpaid: number;
  /** Same month a year earlier; null when that month had no included bookings. */
  lastYearCommission: number | null;
  /** Company monthly target for that calendar month (as the admin dashboard resolves it); null when not set or 0. */
  target: number | null;
  /** Sum of active shops' break-even for that calendar month; null when none is set. */
  breakEven: number | null;
}

export interface ForwardCurrentMonth {
  month: string;
  commission: number;
  /** Commission of this month's bookings ticked fully paid (the paid tick), including their upsell commission. */
  inSoFar: number;
  /** commission - inSoFar: bookings not ticked fully paid. */
  toCome: number;
  bookings: number;
}

export interface ForwardNextMonth {
  month: string;
  commission: number;
  bookings: number;
  lastYearCommission: number | null;
  travelFrom: string;
  travelTo: string;
}

export interface ForwardNext12 {
  commission: number;
  lastYearCommission: number | null;
  bookings: number;
}

export interface ForwardBiggestMonth {
  month: string;
  commission: number;
}

export interface ForwardBalances {
  bookingsUnpaid: number;
  commissionUnpaid: number;
  commissionPaid: number;
  /** commissionPaid / commission, 0..1; 0 when there is no commission. */
  paidShare: number;
  /** Latest travel date (YYYY-MM-DD) among unpaid bookings in the 12 months; null when none. */
  lastUnpaidTravelDate: string | null;
}

export interface ForwardOperatorRow {
  id: string | null;
  name: string;
  commission: number;
}

export interface ForwardAgentRow {
  id: string | null;
  name: string;
  bookings: number;
  commission: number;
}

export interface ForwardsOverview {
  months: ForwardMonthRow[];
  currentMonth: ForwardCurrentMonth;
  nextMonth: ForwardNextMonth;
  next12: ForwardNext12;
  biggestMonth: ForwardBiggestMonth | null;
  balances: ForwardBalances;
  byOperator: ForwardOperatorRow[];
  byAgent: ForwardAgentRow[];
}

export interface ForwardBookingRow {
  bookingId: string;
  clientId: string;
  transactionId: string;
  clientName: string;
  title: string | null;
  destination: string | null;
  /** YYYY-MM-DD. */
  travelDate: string;
  /** travelDate - 56 days, YYYY-MM-DD. */
  paymentDate: string;
  operatorName: string | null;
  commission: number;
  fullyPaid: boolean;
}

export interface ForwardUpcomingResponse {
  days: number;
  from: string;
  to: string;
  bookings: ForwardBookingRow[];
  totals: { bookings: number; commission: number; bookingsUnpaid: number };
}

export interface ForwardMonthBookingRow extends ForwardBookingRow {
  agentName: string | null;
}

export interface ForwardMonthBookingsResponse {
  month: string;
  travelFrom: string;
  travelTo: string;
  bookings: ForwardMonthBookingRow[];
  totals: { bookings: number; commission: number; commissionPaid: number; commissionUnpaid: number; sales: number };
}

// ─── Repository rows (raw, numbers already converted) ───

export interface MonthlyTotalsRaw {
  month: string;
  bookings: number;
  sales: number;
  commission: number;
  commissionPaid: number;
  bookingsUnpaid: number;
  lastUnpaidTravelDate: string | null;
}

/** Sum of the org's active shops' break-even for one calendar month. */
export interface BreakEvenTotalRaw {
  year: number;
  month: number;
  total: number;
}

export interface OperatorCommissionRaw {
  id: string | null;
  name: string | null;
  commission: number;
}

export interface AgentTotalsRaw {
  id: string | null;
  name: string | null;
  bookings: number;
  commission: number;
}

export interface ForwardBookingRaw {
  bookingId: string;
  clientId: string;
  transactionId: string;
  firstName: string;
  surename: string;
  title: string | null;
  destination: string | null;
  travelDate: string;
  operatorName: string | null;
  commission: number;
  sales: number;
  fullyPaid: boolean;
  agentName: string | null;
}
