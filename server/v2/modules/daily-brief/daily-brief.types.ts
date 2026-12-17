import type { BriefDay, BriefFeedKind } from "@shared/daily-brief/daily-brief.contract";

/** An active branch of the agency, as the scope pills need it. */
export interface BriefBranch {
  id: string;
  name: string;
  branchType: "shop" | "homeworker";
}

/** What "View for" resolved to: the agents and branches the figures are narrowed to. */
export interface ResolvedScope {
  key: string;
  kind: "agency" | "branch" | "homeworkers";
  /** The shop's id for a branch scope. */
  branchId: string | null;
  /** The homeworker branches for a Homeworkers scope. */
  homeworkerBranchIds: string[];
  /** Shop or "Homeworkers" name for the H1; null for the whole agency. */
  name: string | null;
}

export interface BriefBookingAgent {
  bookingId: string;
  agentId: string | null;
  agentName: string | null;
  branchId: string | null;
}

export interface BriefDayBooking {
  bookingId: string;
  agentId: string | null;
  clientName: string;
  destination: string | null;
  profit: number;
}

export interface BriefLoadCount {
  userId: string;
  open: number;
  overdue: number;
}

export interface BriefOverdueRecord {
  id: string;
  kind: "Task" | "Ticket";
  userId: string;
  title: string;
  dueDate: Date;
}

export interface BriefTickRow {
  pointKey: string;
  tickedByName: string | null;
}

export interface BriefFeedRow {
  id: string;
  action: string;
  actorUserId: string | null;
  actorName: string | null;
  entityLabel: string | null;
  createdAt: Date;
}

export interface BriefDayWindow {
  day: BriefDay;
  /** London midnight of the day. */
  from: Date;
  /** Exclusive end: the next midnight for yesterday, the end of today for today. */
  to: Date;
}

export const FEED_ACTIONS = [
  "enquiry.create", "message.quote_link", "booking.create", "deal.lost", "departure.paid",
  "balance.payment_recorded", "balance.due_moved", "balance.reminder_sent",
] as const;
export type FeedAction = (typeof FEED_ACTIONS)[number];

export const FEED_KIND_BY_ACTION: Record<FeedAction, BriefFeedKind> = {
  "enquiry.create": "enquiry",
  "message.quote_link": "quote",
  "booking.create": "booking",
  "deal.lost": "lost",
  "departure.paid": "payment",
  "balance.payment_recorded": "payment",
  "balance.due_moved": "payment",
  "balance.reminder_sent": "payment",
};
