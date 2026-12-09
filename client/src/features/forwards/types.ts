// Mirrors server/v2/modules/forwards/forwards.types.ts (response shapes only).

export interface ForwardMonthRow {
  /** Payment month, YYYY-MM (London). */
  month: string;
  /** Earliest travel date (YYYY-MM-DD) that pays in this month. */
  travelFrom: string;
  /** Latest travel date (YYYY-MM-DD) that pays in this month. */
  travelTo: string;
  bookings: number;
  sales: number;
  commission: number;
  commissionPaid: number;
  commissionUnpaid: number;
  bookingsUnpaid: number;
  lastYearCommission: number | null;
  /** Company monthly target; null when not set. */
  target: number | null;
  /** Company monthly break-even; null when not set. */
  breakEven: number | null;
}

export interface ForwardCurrentMonth {
  month: string;
  commission: number;
  inSoFar: number;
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
  /** 0..1 */
  paidShare: number;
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
  /** YYYY-MM-DD */
  travelDate: string;
  /** YYYY-MM-DD */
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
