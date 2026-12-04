// The single definition of "my active tickets", shared by the tickets page's
// default view and the sidebar's badge count.
//
// Rule (product decision): "My tickets" = tickets assigned to me, nothing else.
// "Raised by me" = every ticket I created, whoever holds it. One predicate,
// used by the page and the badge, keeps the two numbers equal.
//
// The server-side half of this (ticket.repository.ts's buildTicketScopeConds
// scoping `agent`/`homeworker` to tickets.userId — the CREATOR — instead of
// creator-or-assignee) is now fixed too, so a ticket someone else assigned to
// you reaches both the badge and the "My tickets" list.

import type { Ticket } from "../types";

type TicketLike = Pick<Ticket, "userId" | "assignedTo" | "status"> & { replyCount?: number };

/** Not yet done: anything a person still has to act on. */
export function isActiveTicket(ticket: Pick<Ticket, "status">): boolean {
  const status = (ticket.status || "").toLowerCase();
  return status !== "resolved" && status !== "closed";
}

/**
 * Whether `userId` should see this ticket under "My tickets": ONLY tickets
 * assigned to them. Tickets they raised for someone else (or left unassigned)
 * are not "mine"; they live under "Raised by me" (see isRaisedByMe).
 */
export function isMyTicket(ticket: TicketLike, userId: string | undefined): boolean {
  if (!userId) return false;
  return ticket.assignedTo === userId;
}

/** "Raised by me": every ticket `userId` created, whoever it is assigned to (or nobody). */
export function isRaisedByMe(ticket: TicketLike, userId: string | undefined): boolean {
  if (!userId) return false;
  return ticket.userId === userId;
}

/**
 * The sidebar badge number. Tolerates a missing/!Array payload so the badge can
 * be driven straight off a query that hasn't resolved yet.
 */
export function countMyActiveTickets(tickets: unknown, userId: string | undefined): number {
  if (!Array.isArray(tickets) || !userId) return 0;
  return (tickets as TicketLike[]).filter((t) => isMyTicket(t, userId) && isActiveTicket(t)).length;
}

/** Resolving a ticket takes it off the active queue, so the page returns to the list afterwards. */
export function leavesPageAfterStatus(status: string): boolean {
  return status.trim().toLowerCase() === "resolved";
}
