// HTTP contract of the admin dashboard endpoints (mirrors server/v2/modules/organization-overview).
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
  avgPerBooking: { value: number; previous: number | null };
  workingDaysLeft: number;
}

export interface PeriodFigures {
  profit: number;
  sales: number;
  bookings: number;
}

export interface TeamSalesRow {
  id: string;
  name: string;
  isHomeworker: boolean;
  branches: Array<{ id: string; name: string }>;
  today: PeriodFigures;
  week: PeriodFigures;
  month: PeriodFigures;
  avgPerBooking: number;
  /** Month target; 0 = not set. */
  target: number;
  toGo: number;
}

export interface TeamSalesPeriods {
  today: PeriodFigures;
  week: PeriodFigures;
  month: PeriodFigures;
}

export interface TeamSalesResponse {
  rows: TeamSalesRow[];
  unassigned: TeamSalesPeriods;
  totals: TeamSalesPeriods & { avgPerBooking: number; target: number; toGo: number };
}

export interface ProfitTrendRow {
  /** YYYY-MM */
  month: string;
  profit: number;
  bookings: number;
  target: number | null;
}

export interface ProfitTrendResponse {
  months: number;
  rows: ProfitTrendRow[];
}

export type ActivityPeriod = "today" | "week" | "month";

export interface TeamActivityRow {
  id: string;
  name: string;
  isHomeworker: boolean;
  enquiries: number;
  quotesSent: number;
  followUpsDone: number;
  bookings: number;
  /** bookings / quotesSent as a ratio. */
  conversion: number;
}

export interface TeamActivityResponse {
  period: ActivityPeriod;
  /** Window start (server-formatted). */
  from: string;
  /** Window end (server-formatted). */
  to: string;
  rows: TeamActivityRow[];
  totals: Omit<TeamActivityRow, "id" | "name" | "isHomeworker">;
}
