/** Raw profit/bookings totals for one window (repository output). */
export interface WindowProfit {
  profit: number;
  bookings: number;
}

export interface HeadlineTotals {
  today: WindowProfit;
  todayPrev: WindowProfit;
  week: WindowProfit;
  weekPrev: WindowProfit;
  month: WindowProfit;
  monthPrev: WindowProfit;
  prevFullMonth: WindowProfit;
}

/** Current figure with a like-for-like previous; previous* are null when there is nothing to compare. */
export interface HeadlineComparison {
  profit: number;
  bookings: number;
  previousProfit: number | null;
  previousBookings: number | null;
}

export interface HeadlineResponse {
  today: HeadlineComparison;
  week: HeadlineComparison;
  month: HeadlineComparison;
  /** This month's profit per booking (incl. upsells); previous = full previous month, null with no bookings. */
  avgPerBooking: { value: number; previous: number | null };
  /** Mon-Fri London dates from today inclusive to month end; no bank holidays excluded. */
  workingDaysLeft: number;
}

export interface PeriodFigures {
  profit: number;
  sales: number;
  bookings: number;
}

/** One seller's (or the unassigned bucket's) figures for the three periods. */
export interface AgentPeriodTotals {
  /** transaction.user_id; null when the deal has no owner. */
  agentId: string | null;
  today: PeriodFigures;
  week: PeriodFigures;
  month: PeriodFigures;
}

export interface TeamSalesRow {
  id: string;
  name: string;
  firstName: string;
  avatarUrl: string | null;
  isHomeworker: boolean;
  branches: Array<{ id: string; name: string }>;
  today: PeriodFigures;
  week: PeriodFigures;
  month: PeriodFigures;
  /** Month profit / month bookings; 0 with no bookings. */
  avgPerBooking: number;
  /** Month target; 0 = not set. */
  target: number;
  /** max(0, target - month profit) when a target is set, else 0. */
  toGo: number;
}

export interface TeamSalesTotals {
  today: PeriodFigures;
  week: PeriodFigures;
  month: PeriodFigures;
  avgPerBooking: number;
  /** Sum of the listed rows' targets. */
  target: number;
  /** Sum of each row's own shortfall (never target total minus profit total). */
  toGo: number;
}

export interface TeamSalesResponse {
  rows: TeamSalesRow[];
  /** Sellers without a row (suspended, left, non-agent) and deals with no owner. */
  unassigned: { today: PeriodFigures; week: PeriodFigures; month: PeriodFigures };
  /** Rows + unassigned: reconciles with /headline for the same scope. */
  totals: TeamSalesTotals;
}

export interface ProfitTrendRow {
  /** London month key, YYYY-MM. */
  month: string;
  profit: number;
  bookings: number;
  /** Org/branch target for that month; null when none is set. */
  target: number | null;
}

export interface ProfitTrendResponse {
  months: number;
  rows: ProfitTrendRow[];
}

export interface MonthlyProfitRow {
  month: string;
  commission: number;
  bookings: number;
}

/** Bookings created in one window per deal owner (null = unowned deals). */
export interface AgentBookingCount {
  agentId: string | null;
  bookings: number;
}

export type ActivityPeriod = "today" | "week" | "month";

export interface AgentActivityCounts {
  agentId: string;
  enquiries: number;
  quotesSent: number;
  followUpsDone: number;
}

export interface TeamActivityRow {
  id: string;
  name: string;
  firstName: string;
  avatarUrl: string | null;
  isHomeworker: boolean;
  enquiries: number;
  quotesSent: number;
  followUpsDone: number;
  bookings: number;
  /** bookings / quotesSent as a ratio (0.25 = 25%); 0 when no quotes were sent. */
  conversion: number;
}

export interface TeamActivityResponse {
  period: ActivityPeriod;
  from: string;
  to: string;
  rows: TeamActivityRow[];
  totals: Omit<TeamActivityRow, "id" | "name" | "firstName" | "avatarUrl" | "isHomeworker">;
}
