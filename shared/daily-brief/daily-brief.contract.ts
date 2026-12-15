// Daily Brief: the contract between server/v2/modules/daily-brief and client/src/features/daily-brief.
// Every figure is real data for one UK calendar day; nothing here is sample content.

export type BriefDay = "today" | "yesterday";

/** "agency", "homeworkers" or "branch:<uuid>" (a shop). */
export type BriefScopeKey = string;

export const BRIEF_SCOPE_AGENCY = "agency";
export const BRIEF_SCOPE_HOMEWORKERS = "homeworkers";
export const BRIEF_SCOPE_BRANCH_PREFIX = "branch:";

/** Max rows kept in each list so one payload stays small. */
export const BRIEF_FEED_LIMIT = 8;
export const BRIEF_LATE_ITEMS_PER_AGENT = 20;
export const BRIEF_PAYMENT_ROWS_LIMIT = 50;

export interface BriefScopeOption {
  key: BriefScopeKey;
  label: string;
}

export interface BriefProfitFigure {
  profit: number;
  bookings: number;
}

export interface BriefTarget {
  /** Month profit target in pounds; null when none is set (a target of 0 means unset). */
  target: number | null;
  /** Month profit as a percentage of the target; null when no target. */
  percent: number | null;
  toGo: number;
  /** Pounds a working day still needed; null when no target or no working days are left. */
  perDay: number | null;
  workingDaysLeft: number;
}

export interface BriefKpis {
  day: BriefProfitFigure;
  /** Same weekday last week (up to the same time of day when the day is today); agency view only. */
  dayVsLastWeek: { profit: number; bookings: number } | null;
  last7: BriefProfitFigure;
  month: BriefProfitFigure & { monthKey: string };
  target: BriefTarget;
  avgPerBooking: number;
}

export type BriefCountKey = "enquiries" | "quotes" | "bookings" | "lost";

export interface BriefCount {
  key: BriefCountKey;
  value: number;
  /** Same day last week (so far when today); agency view only. */
  lastWeek: number | null;
  /** The whole agency's figure, for the "N of M across the agency" line in a scoped view. */
  agencyTotal: number;
}

export interface BriefLateItem {
  id: string;
  kind: "Task" | "Ticket";
  title: string;
  daysLate: number;
}

export interface BriefOpenOverdue {
  open: number;
  overdue: number;
}

export interface BriefAgentRow {
  id: string;
  name: string;
  avatarUrl: string | null;
  /** Branch name(s), or "Homeworker". */
  base: string;
  enquiries: number;
  quotes: number;
  bookings: number;
  lost: number;
  tasks: BriefOpenOverdue;
  tickets: BriefOpenOverdue;
  lateItems: BriefLateItem[];
}

export interface BriefAgents {
  rows: BriefAgentRow[];
  totals: {
    enquiries: number;
    quotes: number;
    bookings: number;
    lost: number;
    tasks: BriefOpenOverdue;
    tickets: BriefOpenOverdue;
  };
}

export type BriefMeetingKind = "Win" | "Money" | "Travel" | "Team" | "Check in" | "Target";

export interface BriefMeetingPoint {
  /** Stable, scope-independent key the shared tick is stored under. */
  key: string;
  kind: BriefMeetingKind;
  text: string;
  ticked: boolean;
  tickedByName: string | null;
}

export interface BriefMeeting {
  /** UK date (YYYY-MM-DD) the ticks are stored against. */
  date: string;
  points: BriefMeetingPoint[];
}

export type BriefFeedKind = "enquiry" | "quote" | "booking" | "lost" | "payment";

export interface BriefFeedItem {
  id: string;
  /** ISO instant. */
  at: string;
  kind: BriefFeedKind;
  text: string;
}

export type BriefMissing = "passports" | "tickets" | "balance";

export interface BriefTrip {
  bookingId: string;
  clientName: string;
  title: string | null;
  destination: string | null;
  travellers: number;
  agentName: string | null;
  missing: BriefMissing[];
}

export interface BriefDepartureDay {
  /** UK date YYYY-MM-DD. */
  date: string;
  isToday: boolean;
  trips: BriefTrip[];
}

export interface BriefPaymentRow {
  bookingId: string;
  clientName: string;
  title: string | null;
  haysRef: string;
  agentName: string | null;
  /** The balance due date, YYYY-MM-DD. */
  dueDate: string;
  /** Whole days past the due date; 0 or less = not yet overdue. */
  daysOverdue: number;
}

export interface BriefPayments {
  overdue: number;
  dueByWeekEnd: number;
  /** The Sunday that closes "this week" (UK), YYYY-MM-DD. */
  weekEnd: string;
  rows: BriefPaymentRow[];
}

export interface DailyBrief {
  day: BriefDay;
  /** UK date the figures are for. */
  date: string;
  scope: BriefScopeKey;
  scopeName: string | null;
  scopes: BriefScopeOption[];
  /** ISO instant the payload was built. */
  generatedAt: string;
  kpis: BriefKpis;
  counts: BriefCount[];
  agents: BriefAgents;
  meeting: BriefMeeting;
  feed: BriefFeedItem[];
  departures: BriefDepartureDay[];
  payments: BriefPayments;
}

export interface BriefTickBody {
  date: string;
  ticked: boolean;
}

export interface BriefTickResult {
  key: string;
  date: string;
  ticked: boolean;
}
