import { describe, expect, it } from "vitest";
import type { BriefAgentRow } from "@shared/daily-brief/daily-brief.contract";
import type { DepartureRow } from "../departures/departures.types";
import type { TeamRosterEntry } from "../organization-overview/organization-overview.types";
import {
  addDaysYmd,
  applyTicks,
  buildAgents,
  buildCounts,
  buildDepartureDays,
  buildFeed,
  buildLateItems,
  buildMeetingDrafts,
  buildPayments,
  buildTarget,
  daysBetweenYmd,
  mergeCounts,
  resolveWindows,
  weekEndSunday,
} from "./daily-brief.math";

// Monday 14 Dec 2026, 15:30 GMT.
const NOW = new Date("2026-12-14T15:30:00Z");

function person(id: string, over: Partial<TeamRosterEntry> = {}): TeamRosterEntry {
  return { id, name: `${id} Smith`, firstName: id, avatarUrl: null, isHomeworker: false, branches: [{ id: "b1", name: "Leeds", code: null }], target: 0, ...over };
}

function departure(id: string, over: Partial<DepartureRow> & { checks?: Partial<DepartureRow["checks"]> } = {}): DepartureRow {
  const { checks, ...rest } = over;
  return {
    bookingId: id,
    transactionId: `t-${id}`,
    clientId: `c-${id}`,
    clientName: `Client ${id}`,
    leadPassenger: `Client ${id}`,
    travelDate: "2026-12-15",
    nights: 7,
    travellers: 2,
    title: "Week in Spain",
    destination: "Spain",
    operatorName: null,
    operatorLogoUrl: null,
    haysRef: `HAY-${id}`,
    supplierRef: "",
    checks: { checkIn: false, ticketsInHouse: true, passportInfo: true, ticketsPickUp: false, completed: false, fullyPaid: false, ...checks },
    lastChange: null,
    finalBalanceDate: "2026-12-30",
    effectiveDue: "2026-12-30",
    paidVia: null,
    owing: !checks?.fullyPaid,
    dueNow: false,
    ...rest,
  };
}

describe("dates", () => {
  it("resolves the windows of today and yesterday in London time", () => {
    const t = resolveWindows("today", NOW);
    expect(t.date).toBe("2026-12-14");
    expect(t.dayStart.toISOString()).toBe("2026-12-14T00:00:00.000Z");
    expect(t.dayEnd.toISOString()).toBe("2026-12-15T00:00:00.000Z");
    // Same weekday last week, only up to the same time of day.
    expect(t.prev.from.toISOString()).toBe("2026-12-07T00:00:00.000Z");
    expect(t.prev.to.toISOString()).toBe("2026-12-07T15:30:00.000Z");
    expect(t.last7.from.toISOString()).toBe("2026-12-08T00:00:00.000Z");
    expect(t.month.from.toISOString()).toBe("2026-12-01T00:00:00.000Z");
    expect(t.monthKey).toBe("2026-12");

    const y = resolveWindows("yesterday", NOW);
    expect(y.date).toBe("2026-12-13");
    expect(y.prev.to.toISOString()).toBe("2026-12-07T00:00:00.000Z");
    expect(y.month.to.toISOString()).toBe("2026-12-14T00:00:00.000Z");
  });

  it("uses the previous month when yesterday is the last day of it", () => {
    const y = resolveWindows("yesterday", new Date("2026-12-01T10:00:00Z"));
    expect(y.date).toBe("2026-11-30");
    expect(y.monthKey).toBe("2026-11");
    expect(y.month.from.toISOString()).toBe("2026-11-01T00:00:00.000Z");
  });

  it("does day arithmetic on dates", () => {
    expect(addDaysYmd("2026-12-30", 3)).toBe("2027-01-02");
    expect(daysBetweenYmd("2026-12-05", "2026-12-14")).toBe(9);
    expect(weekEndSunday("2026-12-14")).toBe("2026-12-20");
    expect(weekEndSunday("2026-12-20")).toBe("2026-12-20");
    expect(weekEndSunday("2026-12-19")).toBe("2026-12-20");
  });
});

describe("buildTarget", () => {
  it("treats 0 as unset", () => {
    expect(buildTarget(0, 500, 10)).toEqual({ target: null, percent: null, toGo: 0, perDay: null, workingDaysLeft: 10 });
  });
  it("works out percent, what is left and the daily need", () => {
    const t = buildTarget(10000, 2500, 15);
    expect(t.percent).toBe(25);
    expect(t.toGo).toBe(7500);
    expect(t.perDay).toBe(500);
  });
  it("has no daily need once the target is met or no working days remain", () => {
    expect(buildTarget(1000, 1500, 5).toGo).toBe(0);
    expect(buildTarget(1000, 100, 0).perDay).toBeNull();
  });
});

describe("counts and agents", () => {
  const current = mergeCounts(
    [{ agentId: "a", enquiries: 3, quotesSent: 2 }, { agentId: "b", enquiries: 1, quotesSent: 0 }],
    [{ agentId: "a", bookings: 1 }, { agentId: null, bookings: 4 }],
    [{ agentId: "b", count: 2 }],
  );

  it("merges the three reads per agent and ignores unowned rows", () => {
    expect(current.get("a")).toEqual({ enquiries: 3, quotes: 2, bookings: 1, lost: 0 });
    expect(current.get("b")).toEqual({ enquiries: 1, quotes: 0, bookings: 0, lost: 2 });
    expect(current.size).toBe(2);
  });

  it("gives the trend only in the agency view and the agency total in a scoped view", () => {
    const last = mergeCounts([{ agentId: "a", enquiries: 1, quotesSent: 1 }], [], []);
    // Agency view: the view's figures ARE the agency's, with last week's beside them.
    const agency = buildCounts(current, current, last);
    expect(agency.find((c) => c.key === "enquiries")).toEqual({ key: "enquiries", value: 4, lastWeek: 1, agencyTotal: 4 });
    // Scoped view: only that view's own deals, no trend, the agency's figure beside it.
    const shopOnly = mergeCounts([{ agentId: "a", enquiries: 3, quotesSent: 2 }], [], []);
    const scoped = buildCounts(shopOnly, current, null);
    expect(scoped.find((c) => c.key === "enquiries")).toEqual({ key: "enquiries", value: 3, lastWeek: null, agencyTotal: 4 });
    expect(scoped.find((c) => c.key === "lost")).toEqual({ key: "lost", value: 0, lastWeek: null, agencyTotal: 2 });
  });

  it("builds a row per person with load, late items and totals, best bookings first", () => {
    const overdue = [
      { id: "t1", kind: "Task" as const, userId: "a", title: "Call back", dueDate: new Date("2026-12-11T09:00:00Z") },
      { id: "k1", kind: "Ticket" as const, userId: "a", title: "Refund", dueDate: new Date("2026-12-13T09:00:00Z") },
    ];
    const agents = buildAgents(
      [person("b"), person("a"), person("h", { isHomeworker: true, branches: [] })],
      current,
      [{ userId: "a", open: 5, overdue: 1 }],
      [{ userId: "a", open: 2, overdue: 1 }],
      overdue,
      NOW,
    );
    expect(agents.rows.map((r) => r.id)).toEqual(["a", "b", "h"]);
    const a = agents.rows[0] as BriefAgentRow;
    expect(a.tasks).toEqual({ open: 5, overdue: 1 });
    expect(a.lateItems.map((i) => [i.kind, i.daysLate])).toEqual([["Task", 3], ["Ticket", 1]]);
    expect(agents.rows[2]?.base).toBe("Homeworker");
    expect(agents.rows[1]?.base).toBe("Leeds");
    expect(agents.totals).toMatchObject({ enquiries: 4, quotes: 2, bookings: 1, lost: 2, tasks: { open: 5, overdue: 1 }, tickets: { open: 2, overdue: 1 } });
  });

  it("shows a task due earlier today as at least a day late", () => {
    const items = buildLateItems([{ id: "t", kind: "Task", userId: "a", title: "x", dueDate: new Date("2026-12-14T08:00:00Z") }], "a", NOW);
    expect(items[0]?.daysLate).toBe(1);
  });
});

describe("departures and payments", () => {
  const agents = new Map([["1", { bookingId: "1", agentId: "a", agentName: "Ann Smith", branchId: "b1" }]]);

  it("groups the next seven days by date and flags what is missing", () => {
    const rows = [
      departure("1", { travelDate: "2026-12-14", checks: { passportInfo: false, ticketsInHouse: false }, dueNow: true }),
      departure("2", { travelDate: "2026-12-14" }),
      departure("3", { travelDate: "2026-12-21" }),
      departure("4", { travelDate: "2026-12-22" }),
      departure("5", { travelDate: "2026-12-10" }),
    ];
    const days = buildDepartureDays(rows, agents, "2026-12-14", 7);
    expect(days.map((d) => d.date)).toEqual(["2026-12-14", "2026-12-21"]);
    expect(days[0]?.isToday).toBe(true);
    expect(days[0]?.trips[0]).toMatchObject({ clientName: "Client 1", agentName: "Ann Smith", missing: ["passports", "tickets", "balance"] });
    expect(days[0]?.trips[1]?.missing).toEqual([]);
  });

  it("lists unpaid balances that are overdue or due by Sunday (by the due date in force), with no amounts", () => {
    const rows = [
      departure("1", { effectiveDue: "2026-12-05", travelDate: "2026-12-30" }),
      // Moved later by staff: the moved date counts, not the operator-weeks date.
      departure("2", { finalBalanceDate: "2026-12-01", effectiveDue: "2026-12-17", travelDate: "2027-01-10" }),
      departure("3", { effectiveDue: "2026-12-21", travelDate: "2027-01-10" }),
      departure("4", { effectiveDue: "2026-12-01", checks: { fullyPaid: true }, paidVia: "payments" }),
    ];
    const p = buildPayments(rows, agents, "2026-12-14");
    expect(p.weekEnd).toBe("2026-12-20");
    expect(p).toMatchObject({ overdue: 1, dueByWeekEnd: 1 });
    expect(p.rows.map((r) => [r.bookingId, r.daysOverdue])).toEqual([["1", 9], ["2", -3]]);
    expect(p.rows[0]).not.toHaveProperty("amount");
  });
});

describe("feed", () => {
  it("writes plain-English lines with the dot kind, and skips unknown actions", () => {
    const base = { actorUserId: "u", entityLabel: null, createdAt: new Date("2026-12-14T09:00:00Z") };
    const feed = buildFeed([
      { id: "1", action: "enquiry.create", actorName: "Ann Smith", ...base },
      { id: "2", action: "booking.create", actorName: "Ann Smith", ...base, entityLabel: "HAY-1234567" },
      { id: "3", action: "deal.lost", actorName: null, ...base },
      { id: "4", action: "departure.paid", actorName: "Bo Jones", ...base, entityLabel: "Pat Lee" },
      { id: "5", action: "message.quote_link", actorName: "Bo Jones", ...base },
      { id: "6", action: "client.update", actorName: "Bo Jones", ...base },
    ]);
    expect(feed.map((f) => [f.kind, f.text])).toEqual([
      ["enquiry", "Ann logged a new enquiry"],
      ["booking", "Ann made a booking (HAY-1234567)"],
      ["lost", "Someone marked a deal as lost"],
      ["payment", "Bo ticked Pat Lee as fully paid"],
      ["quote", "Bo sent a quote to a customer"],
    ]);
    expect(feed[0]?.at).toBe("2026-12-14T09:00:00.000Z");
  });
});

describe("meeting points", () => {
  const input = {
    day: "today" as const,
    todayYmd: "2026-12-14",
    monthName: "December",
    wins: [{ bookingId: "w1", agentId: "a", clientName: "Pat Lee", destination: "Crete", profit: 1234.4 }],
    agentFirstNames: new Map([["a", "Ann"]]),
    payments: [
      { bookingId: "m1", clientName: "Sam Fox", title: null, haysRef: "H", agentName: "Ann Smith", dueDate: "2026-12-05", daysOverdue: 9 },
      { bookingId: "m2", clientName: "Not Yet", title: null, haysRef: "H", agentName: null, dueDate: "2026-12-17", daysOverdue: -3 },
    ],
    departures: [
      { date: "2026-12-15", isToday: false, trips: [{ bookingId: "t1", clientName: "Jo Day", title: null, destination: null, travellers: 2, agentName: "Ann Smith", missing: ["passports" as const, "balance" as const] }] },
    ],
    agents: [
      { id: "a", name: "Ann Smith", avatarUrl: null, base: "Leeds", enquiries: 0, quotes: 0, bookings: 0, lost: 0, tasks: { open: 3, overdue: 2 }, tickets: { open: 1, overdue: 1 }, lateItems: [] },
      { id: "b", name: "Bo Jones", avatarUrl: null, base: "Leeds", enquiries: 0, quotes: 0, bookings: 0, lost: 0, tasks: { open: 0, overdue: 0 }, tickets: { open: 0, overdue: 0 }, lateItems: [] },
    ],
    checkIn: [{ id: "b", name: "Bo Jones" }],
    target: buildTarget(10000, 4000, 12),
  };

  it("builds every kind from real figures with stable keys", () => {
    const drafts = buildMeetingDrafts(input);
    expect(drafts.map((d) => [d.kind, d.key])).toEqual([
      ["Win", "win:w1"],
      ["Money", "money:m1"],
      ["Travel", "travel:t1"],
      ["Team", "team:a"],
      ["Check in", "checkin:b"],
      ["Target", "target"],
    ]);
    expect(drafts[0]?.text).toBe("Ann booked Pat Lee to Crete: £1,234 profit.");
    expect(drafts[1]?.text).toBe("Sam Fox's balance is 9 days overdue (Ann Smith).");
    expect(drafts[2]?.text).toBe("Jo Day leaves tomorrow with passports and the balance still missing (Ann Smith).");
    expect(drafts[3]?.text).toBe("Ann Smith has 2 overdue tasks and 1 overdue ticket.");
    expect(drafts[5]?.text).toBe("£6,000 to go to reach the £10,000 December target, about £500 a working day.");
  });

  it("leaves out Check in for yesterday and Target when none is set", () => {
    const drafts = buildMeetingDrafts({ ...input, day: "yesterday", target: buildTarget(0, 0, 12) });
    expect(drafts.map((d) => d.kind)).not.toContain("Check in");
    expect(drafts.map((d) => d.kind)).not.toContain("Target");
  });

  it("says nothing when there is nothing to say", () => {
    const empty = buildMeetingDrafts({ ...input, wins: [], payments: [], departures: [], agents: [], checkIn: [], target: buildTarget(0, 0, 0) });
    expect(empty).toEqual([]);
  });

  it("applies the shared ticks by key", () => {
    const drafts = buildMeetingDrafts(input);
    const points = applyTicks(drafts, [{ pointKey: "win:w1", tickedByName: "Tina Hay" }, { pointKey: "gone:x", tickedByName: null }]);
    expect(points.find((p) => p.key === "win:w1")).toMatchObject({ ticked: true, tickedByName: "Tina Hay" });
    expect(points.filter((p) => p.ticked)).toHaveLength(1);
  });
});
