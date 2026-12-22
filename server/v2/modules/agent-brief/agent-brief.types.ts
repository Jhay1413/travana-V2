import type { AgentBriefEnquiryStatus, AgentBriefQuoteStatus } from "@shared/agent-brief/agent-brief.contract";

/** A half-open [from, to) window of instants. */
export interface BriefWindow {
  from: Date;
  to: Date;
}

export interface EnquiryRow {
  id: string;
  at: Date;
  clientName: string;
  title: string | null;
  destination: string | null;
  /** The lead_source enum value; null when the deal has none. */
  leadSource: string | null;
  lost: boolean;
  hasBooking: boolean;
  hasQuote: boolean;
  /** An open task on the enquiry whose due date has passed. */
  callBackDue: boolean;
  /** enquiry.status (NEW_LEAD, ACTIVE, ...). */
  stage: string | null;
}

export interface QuoteRow {
  id: string;
  at: Date;
  clientName: string;
  title: string | null;
  nights: number | null;
  price: number;
  profit: number;
  accepted: boolean;
  viewed: boolean;
}

export interface BookingRow {
  id: string;
  at: Date;
  clientName: string;
  title: string | null;
  nights: number | null;
  price: number;
  profit: number;
  totalPence: number;
  paidPence: number;
  legacyTick: boolean;
  /** The balance due date in force, YYYY-MM-DD. */
  dueDate: string;
}

export interface LostRow {
  /** The deal (transaction) id: a deal counts once. */
  id: string;
  at: Date;
  clientName: string;
  kind: "Enquiry" | "Quote" | "Booking";
  title: string | null;
}

/** Figures over all of the person's day, not just the capped lists. */
export interface DayAggregates {
  quotedValue: number;
  quotedProfit: number;
  bookedValue: number;
  /** Distinct lead-source enum values of the day's enquiries. */
  enquirySources: string[];
}

export interface OpenTaskRow {
  id: string;
  title: string;
  dueAt: Date | null;
}

export interface OpenTicketRow {
  id: string;
  title: string;
  status: string;
  dueAt: Date | null;
  openedAt: Date | null;
}

export interface NoteRow {
  body: string;
  updatedAt: Date;
  updatedByName: string | null;
}

export interface SubjectProfile {
  id: string;
  name: string;
  firstName: string;
  avatarUrl: string | null;
}

export interface ChipPerson {
  id: string;
  name: string;
  avatarUrl: string | null;
}

export type { AgentBriefEnquiryStatus, AgentBriefQuoteStatus };
