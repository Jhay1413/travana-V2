import { describe, expect, it } from "vitest";
import { countMyActiveTickets, isActiveTicket, isMyTicket, isRaisedByMe, leavesPageAfterStatus } from "./ticket-filters";

const ME = "user-me";
const OTHER = "user-other";

const ticket = (over: Partial<Parameters<typeof isMyTicket>[0]> = {}) => ({
  userId: OTHER,
  assignedTo: null as string | null,
  status: "Open",
  ...over,
});

describe("isActiveTicket", () => {
  it("keeps anything still to act on and drops finished work", () => {
    expect(isActiveTicket({ status: "Open" })).toBe(true);
    expect(isActiveTicket({ status: "In Progress" })).toBe(true);
    expect(isActiveTicket({ status: "Resolved" })).toBe(false);
    expect(isActiveTicket({ status: "Closed" })).toBe(false);
  });

  // The page compared exact-case, the badge lower-cased. Statuses are free text
  // in the schema, so the tolerant version is the one worth keeping.
  it("is case-insensitive", () => {
    expect(isActiveTicket({ status: "RESOLVED" })).toBe(false);
    expect(isActiveTicket({ status: "closed" })).toBe(false);
  });
});

describe("isMyTicket", () => {
  it("claims a ticket assigned to me, whoever raised it", () => {
    expect(isMyTicket(ticket({ assignedTo: ME }), ME)).toBe(true);
  });

  it("disclaims an unassigned ticket I raised", () => {
    expect(isMyTicket(ticket({ userId: ME, assignedTo: null }), ME)).toBe(false);
  });

  it("disclaims one I raised and handed on, even with replies", () => {
    const handedOn = { userId: ME, assignedTo: OTHER, status: "Open" };
    expect(isMyTicket({ ...handedOn, replyCount: 0 }, ME)).toBe(false);
    expect(isMyTicket({ ...handedOn, replyCount: 2 }, ME)).toBe(false);
  });

  it("disclaims other people's tickets, and everything when signed out", () => {
    expect(isMyTicket(ticket({ assignedTo: OTHER }), ME)).toBe(false);
    expect(isMyTicket(ticket({ assignedTo: ME }), undefined)).toBe(false);
  });
});

describe("isRaisedByMe", () => {
  it("claims every ticket I created: assigned to me, to someone else, or to nobody", () => {
    expect(isRaisedByMe(ticket({ userId: ME, assignedTo: ME }), ME)).toBe(true);
    expect(isRaisedByMe(ticket({ userId: ME, assignedTo: OTHER }), ME)).toBe(true);
    expect(isRaisedByMe(ticket({ userId: ME, assignedTo: null }), ME)).toBe(true);
  });

  it("disclaims tickets others created, and everything when signed out", () => {
    expect(isRaisedByMe(ticket({ userId: OTHER, assignedTo: ME }), ME)).toBe(false);
    expect(isRaisedByMe(ticket({ userId: ME }), undefined)).toBe(false);
  });
});

// The reason this module exists: the badge and the page's default view must
// report the same number.
describe("badge count agrees with the page's default Me / Active view", () => {
  const tickets = [
    { userId: OTHER, assignedTo: ME, status: "Open" }, // assigned to me: counted
    { userId: ME, assignedTo: null, status: "Open" }, // raised, unassigned: not mine
    { userId: ME, assignedTo: OTHER, status: "Open", replyCount: 3 }, // raised, handed on: not mine
    { userId: ME, assignedTo: ME, status: "Resolved" }, // finished: not counted
    { userId: OTHER, assignedTo: OTHER, status: "Open" }, // not mine
  ];

  it("counts exactly the rows the page's filter keeps", () => {
    const listed = tickets.filter((t) => isMyTicket(t, ME) && isActiveTicket(t));
    expect(countMyActiveTickets(tickets, ME)).toBe(listed.length);
    expect(countMyActiveTickets(tickets, ME)).toBe(1);
  });

  it("reads zero rather than throwing before the query resolves", () => {
    expect(countMyActiveTickets(undefined, ME)).toBe(0);
    expect(countMyActiveTickets(tickets, undefined)).toBe(0);
  });
});

describe("leavesPageAfterStatus", () => {
  it("is true only for Resolved", () => {
    expect(leavesPageAfterStatus("Resolved")).toBe(true);
    expect(leavesPageAfterStatus("resolved")).toBe(true);
    expect(leavesPageAfterStatus("Open")).toBe(false);
    expect(leavesPageAfterStatus("Closed")).toBe(false);
  });
});
