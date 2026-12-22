import { describe, expect, it } from "vitest";
import { agentBriefPath } from "@/lib/agent-brief-links";
import {
  avatarColour,
  departureStatus,
  headerLine,
  initials,
  lateLabel,
  londonTime,
  NOT_TRACKED,
  parseDay,
  paymentWhen,
  savedMessage,
  statTiles,
  topBoxes,
  workSub,
  workSummary,
} from "./agent-brief-format";
import type { AgentBriefKpis, AgentBriefPerson, AgentBriefStats } from "../types";

const KPIS: AgentBriefKpis = {
  dayProfit: 214,
  dayBookings: 1,
  last7Profit: 410,
  monthProfit: 1120,
  monthBookings: 6,
  monthKey: "2026-12",
  target: { target: 3000, percent: 37.3, toGo: 1880, perDay: 104.4, workingDaysLeft: 18 },
  avgPerBooking: 186.6,
};

const STATS: AgentBriefStats = {
  enquiries: 2, enquirySources: ["Instagram", "WhatsApp"], quotes: 1, quotedValue: 2380, quotedProfit: 226, bookings: 1, bookedValue: 3450, lost: 1, messagesSent: 18,
  firstReplyMinutes: null, teamFirstReplyMinutes: null,
};

const AGENT: AgentBriefPerson = { id: "u1", name: "Sam Patel", firstName: "Sam", avatarUrl: null, role: "Agent", base: "Durham", onlineSince: null };

describe("links and day", () => {
  it("links to the brief with the day in the query string", () => {
    expect(agentBriefPath("u 1")).toBe("/agency/daily-brief/agents/u%201");
    expect(agentBriefPath("u1", "yesterday")).toBe("/agency/daily-brief/agents/u1?day=yesterday");
    expect(parseDay("?day=yesterday")).toBe("yesterday");
    expect(parseDay("")).toBe("today");
    expect(parseDay("?day=nonsense")).toBe("today");
  });
});

describe("header", () => {
  it("shows initials, a steady colour and the line under the name", () => {
    expect(initials("Sam Patel")).toBe("SP");
    expect(initials("Cher")).toBe("C");
    expect(avatarColour("u1")).toBe(avatarColour("u1"));
    expect(headerLine(AGENT, "today", "2026-12-14")).toBe(`Agent · Durham · online since: ${NOT_TRACKED.toLowerCase()}`);
    expect(headerLine({ ...AGENT, onlineSince: "08:40" }, "today", "2026-12-14")).toBe("Agent · Durham · online since 08:40");
    expect(headerLine(AGENT, "yesterday", "2026-12-13")).toBe("Agent · Durham · Sunday 13 December");
  });

  it("reads London time", () => {
    expect(londonTime("2026-12-14T09:41:00Z")).toBe("09:41");
    expect(londonTime("2026-07-14T09:41:00Z")).toBe("10:41");
  });
});

describe("topBoxes", () => {
  it("builds the five boxes with the target bar", () => {
    const boxes = topBoxes(KPIS, "today", "Sam");
    expect(boxes.map((b) => b.label)).toEqual(["Profit today", "Last 7 days", "This month", "Sam’s target", "Average profit per booking"]);
    expect(boxes[0]).toMatchObject({ value: "£214", sub: "From 1 booking", subTone: "good" });
    expect(boxes[2].sub).toBe("6 bookings in December");
    expect(boxes[3]).toMatchObject({ value: "37%", sub: "£1,880 to go of £3,000 · £104 a day", bar: 37 });
    expect(boxes[4].value).toBe("£187");
  });

  it("handles no target, no bookings and yesterday", () => {
    const boxes = topBoxes({ ...KPIS, dayProfit: 0, dayBookings: 0, avgPerBooking: null, target: { target: null, percent: null, toGo: 0, perDay: null, workingDaysLeft: 0 } }, "yesterday", "Sam");
    expect(boxes[0]).toMatchObject({ label: "Profit yesterday", sub: "No bookings", subTone: "muted" });
    expect(boxes[3]).toMatchObject({ value: "No target", sub: "No target set", bar: null });
    expect(boxes[4].value).toBe("—");
    expect(topBoxes({ ...KPIS, target: { ...KPIS.target, toGo: 0 } }, "today", "Sam")[3].sub).toBe("Target reached");
  });
});

describe("statTiles", () => {
  it("shows real counts and says Not tracked yet for what is not stored", () => {
    const t = statTiles(STATS, "today", null);
    expect(t.map((x) => x.label)).toEqual(["New enquiries", "Quotes sent", "Bookings", "Lost", "First reply, average", "Messages sent from Travana"]);
    expect(t[0].sub).toBe("Instagram, WhatsApp");
    expect(t[1].sub).toBe("£2,380 quoted · £226 profit");
    expect(t[2]).toMatchObject({ value: "1", sub: "£3,450 booked", subTone: "good" });
    expect(t[3].sub).toBe("Reasons: not tracked yet");
    expect(t[4]).toMatchObject({ value: "—", sub: NOT_TRACKED });
    expect(t[5]).toMatchObject({ value: "18", sub: `Online since: ${NOT_TRACKED}` });
  });

  it("handles an empty day and yesterday", () => {
    const t = statTiles({ ...STATS, enquiries: 0, enquirySources: [], quotes: 0, bookings: 0, lost: 0 }, "yesterday", null);
    expect(t.slice(0, 4).map((x) => x.sub)).toEqual(["None", "None", "None", "None"]);
    expect(t[5].sub).toBe("Sent that day");
    expect(statTiles({ ...STATS, enquirySources: [] }, "today", null)[0].sub).toBe(NOT_TRACKED);
  });
});

describe("tasks, tickets, departures, payments", () => {
  const today = "2026-12-14";
  const yesterday = "2026-12-13";

  it("words the due and opened dates", () => {
    expect(workSub("Task", { id: "t", title: "x", dueAt: "2026-12-14T09:00:00Z", openedAt: null, daysLate: 0 }, today, yesterday)).toBe("Due today");
    expect(workSub("Task", { id: "t", title: "x", dueAt: "2026-12-11T09:00:00Z", openedAt: null, daysLate: 3 }, today, yesterday)).toBe("Due Fri 11 Dec");
    expect(workSub("Task", { id: "t", title: "x", dueAt: null, openedAt: null, daysLate: 0 }, today, yesterday)).toBe("No due date");
    expect(workSub("Ticket", { id: "k", title: "x", dueAt: null, openedAt: "2026-12-14T08:00:00Z", daysLate: 0 }, today, yesterday)).toBe("Opened today");
    expect(workSub("Ticket", { id: "k", title: "x", dueAt: null, openedAt: "2026-12-13T08:00:00Z", daysLate: 0 }, today, yesterday)).toBe("Opened yesterday");
    expect(workSub("Ticket", { id: "k", title: "x", dueAt: null, openedAt: "2026-12-12T08:00:00Z", daysLate: 0 }, today, yesterday)).toBe("Opened Sat 12 Dec");
    expect(lateLabel(1)).toBe("1 day late");
    expect(lateLabel(3)).toBe("3 days late");
    expect(workSummary(5, 0)).toBe("5 open");
    expect(workSummary(6, 2)).toBe("6 open · 2 overdue");
  });

  it("says Ready or what is missing", () => {
    const base = { bookingId: "b", date: "2026-12-16", clientName: "C", trip: null };
    expect(departureStatus({ ...base, missing: [] })).toEqual({ text: "Ready", ready: true });
    expect(departureStatus({ ...base, missing: ["passports", "balance"] })).toEqual({ text: "Passport missing, Balance overdue", ready: false });
  });

  it("words when a payment is due", () => {
    const p = { bookingId: "b", clientName: "C", trip: null, haysRef: "H", amount: 600, dueDate: "2026-12-17", daysOverdue: -3 };
    expect(paymentWhen(p, today)).toEqual({ text: "Due Thu 17 Dec", overdue: false });
    expect(paymentWhen({ ...p, dueDate: today, daysOverdue: 0 }, today)).toEqual({ text: "Due today", overdue: false });
    expect(paymentWhen({ ...p, daysOverdue: 9 }, today)).toEqual({ text: "9 days overdue", overdue: true });
    expect(paymentWhen({ ...p, daysOverdue: 1 }, today).text).toBe("1 day overdue");
  });

  it("confirms a save with the managers-only wording", () => {
    expect(savedMessage("2026-12-14T14:05:00Z")).toBe("Saved at 14:05. Only managers can see these.");
    expect(savedMessage(null)).toBe("");
  });
});
