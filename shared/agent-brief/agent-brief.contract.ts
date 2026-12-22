// Agent brief: the contract between server/v2/modules/agent-brief and client/src/features/agent-brief.
// One agent's UK day in depth. Every figure is real data. A figure Travana does not store yet is null
// (first reply time, "online since", lost reasons); the page shows "Not tracked yet" for those.

import type { BriefDay, BriefMissing, BriefTarget } from "../daily-brief/daily-brief.contract";

export type { BriefDay, BriefMissing, BriefTarget };

export const AGENT_BRIEF_NOTE_MAX = 5000;
/** Max rows kept in each list so one payload stays small. */
export const AGENT_BRIEF_LIST_LIMIT = 50;
export const AGENT_BRIEF_DEPARTURE_DAYS = 7;

export interface AgentBriefPerson {
  id: string;
  name: string;
  firstName: string;
  avatarUrl: string | null;
  /** "Owner", "Manager", "Agent" or "Homeworker". */
  role: string;
  /** Branch name(s), or "Works from home". */
  base: string;
  /** HH:MM London time the person first signed in today; null = not tracked yet. */
  onlineSince: string | null;
}

/** One chip of the agent switcher. */
export interface AgentBriefSwitchItem {
  id: string;
  name: string;
  avatarUrl: string | null;
  /** Open overdue tasks and tickets. */
  lateCount: number;
}

export interface AgentBriefKpis {
  dayProfit: number;
  dayBookings: number;
  last7Profit: number;
  monthProfit: number;
  monthBookings: number;
  /** YYYY-MM of the selected day. */
  monthKey: string;
  target: BriefTarget;
  /** Month profit per booking; null when there are no bookings this month. */
  avgPerBooking: number | null;
}

export interface AgentBriefStats {
  enquiries: number;
  /** Distinct "came in by" words of the day's enquiries (only where known). */
  enquirySources: string[];
  quotes: number;
  quotedValue: number;
  quotedProfit: number;
  bookings: number;
  bookedValue: number;
  lost: number;
  /** Messages sent from Travana by this person that day (see the server math for what counts). */
  messagesSent: number;
  /** Not tracked yet: always null. */
  firstReplyMinutes: number | null;
  teamFirstReplyMinutes: number | null;
}

export type AgentBriefEnquiryStatus = "New" | "Contacted" | "Call back due" | "Quote sent" | "Booked" | "Lost";

export interface AgentBriefEnquiry {
  id: string;
  /** ISO instant. */
  at: string;
  clientName: string;
  trip: string | null;
  /** Friendly lead-source word; null when the deal has none. */
  cameInBy: string | null;
  /** Not tracked yet: always null. */
  firstReplyMinutes: number | null;
  status: AgentBriefEnquiryStatus;
}

export type AgentBriefQuoteStatus = "Sent" | "Viewed" | "Accepted";

export interface AgentBriefQuote {
  id: string;
  at: string;
  clientName: string;
  trip: string | null;
  price: number;
  profit: number;
  status: AgentBriefQuoteStatus;
}

export interface AgentBriefBooking {
  id: string;
  at: string;
  clientName: string;
  trip: string | null;
  price: number;
  profit: number;
  /** "Paid in full", "Deposit £350 paid", "Balance £440 due Sat 19 Dec" or "No payment yet". */
  payment: string;
}

export interface AgentBriefLost {
  id: string;
  at: string;
  clientName: string;
  /** What was lost: "Enquiry", "Quote" or "Booking" with the trip. */
  what: string;
  /** Not tracked yet: always null. */
  reason: string | null;
}

export type AgentBriefEventKind = "enquiry" | "quote" | "booking" | "lost";

export interface AgentBriefEvent {
  at: string;
  kind: AgentBriefEventKind;
  text: string;
}

export interface AgentBriefWorkItem {
  id: string;
  title: string;
  /** A ticket's current status (restored when a tick is undone); null for a task. */
  status: string | null;
  /** ISO instant the item is due; null = no due date. */
  dueAt: string | null;
  /** ISO instant a ticket was opened; null for a task. */
  openedAt: string | null;
  /** Whole London days past the due date; 0 = not late. */
  daysLate: number;
}

export interface AgentBriefWork {
  items: AgentBriefWorkItem[];
  open: number;
  overdue: number;
}

export interface AgentBriefDeparture {
  bookingId: string;
  /** UK date YYYY-MM-DD. */
  date: string;
  clientName: string;
  trip: string | null;
  /** Empty = ready. */
  missing: BriefMissing[];
}

export interface AgentBriefPayment {
  bookingId: string;
  clientName: string;
  trip: string | null;
  haysRef: string;
  /** Pounds still to pay. */
  amount: number;
  /** The balance due date, YYYY-MM-DD. */
  dueDate: string;
  /** Whole days past the due date; 0 or less = not yet overdue. */
  daysOverdue: number;
}

export type AgentBriefPointKind = "Win" | "Overdue" | "Money" | "Travel" | "Follow up" | "Target" | "Check in";

export interface AgentBriefPoint {
  key: string;
  kind: AgentBriefPointKind;
  text: string;
}

export interface AgentBriefNote {
  body: string;
  /** ISO instant; null when no note has been saved yet. */
  updatedAt: string | null;
  updatedByName: string | null;
}

export interface AgentBrief {
  day: BriefDay;
  /** UK date the figures are for. */
  date: string;
  /** ISO instant the payload was built. */
  generatedAt: string;
  agent: AgentBriefPerson;
  switcher: AgentBriefSwitchItem[];
  kpis: AgentBriefKpis;
  stats: AgentBriefStats;
  enquiries: AgentBriefEnquiry[];
  quotes: AgentBriefQuote[];
  bookings: AgentBriefBooking[];
  lost: AgentBriefLost[];
  timeline: AgentBriefEvent[];
  tasks: AgentBriefWork;
  tickets: AgentBriefWork;
  points: AgentBriefPoint[];
  departures: AgentBriefDeparture[];
  payments: AgentBriefPayment[];
  note: AgentBriefNote;
}

export interface AgentBriefNoteBody {
  body: string;
}
