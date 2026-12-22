import { describe, expect, it } from "vitest";
import type { AgentBriefWork } from "@shared/agent-brief/agent-brief.contract";
import {
  averagePerBooking,
  baseLabel,
  buildBookings,
  buildDepartures,
  buildEnquiries,
  buildLost,
  buildPayments,
  buildPoints,
  buildQuotes,
  buildTasks,
  buildTickets,
  buildTimeline,
  cameInByLabel,
  distinctCameInBy,
  enquiryStatus,
  paymentText,
  quoteStatus,
  roleLabel,
  shortDate,
  tripLabel,
} from "./agent-brief.math";
import type { EnquiryRow, QuoteRow } from "./agent-brief.types";
import type { CoreRow } from "../balances/balances.types";
import type { DepartureRow } from "../departures/departures.types";

const NOW = new Date("2026-12-14T15:30:00Z");

function enquiry(over: Partial<EnquiryRow> = {}): EnquiryRow {
  return {
    id: "e1", at: new Date("2026-12-14T09:00:00Z"), clientName: "Laura Kent", title: null, destination: "Maldives", leadSource: "INSTAGRAM",
    lost: false, hasBooking: false, hasQuote: false, callBackDue: false, stage: "NEW_LEAD", ...over,
  };
}

describe("enquiryStatus", () => {
  it("picks the strongest real state: lost, booked, call back due, quoted, new, contacted", () => {
    expect(enquiryStatus(enquiry({ lost: true, hasBooking: true }))).toBe("Lost");
    expect(enquiryStatus(enquiry({ hasBooking: true, callBackDue: true }))).toBe("Booked");
    expect(enquiryStatus(enquiry({ callBackDue: true, hasQuote: true }))).toBe("Call back due");
    expect(enquiryStatus(enquiry({ hasQuote: true }))).toBe("Quote sent");
    expect(enquiryStatus(enquiry())).toBe("New");
    expect(enquiryStatus(enquiry({ stage: "ACTIVE" }))).toBe("Contacted");
  });
});

describe("words", () => {
  it("writes the lead source in friendly words and null when unknown", () => {
    expect(cameInByLabel("PHONE_ENQUIRY")).toBe("Phone");
    // SHOP is the column default, so it cannot be told from "never set": not tracked yet.
    expect(cameInByLabel("SHOP")).toBeNull();
    expect(cameInByLabel(null)).toBeNull();
    expect(cameInByLabel("SOMETHING_NEW")).toBeNull();
  });

  it("builds trip labels", () => {
    expect(tripLabel("Algarve", 7)).toBe("Algarve · 7 nights");
    expect(tripLabel("Paris", 1)).toBe("Paris · 1 night");
    expect(tripLabel("Paris", 0)).toBe("Paris");
    expect(tripLabel(" ", 3)).toBeNull();
    expect(shortDate("2026-12-19")).toBe("Sat 19 Dec");
  });

  it("enquiry rows keep the trip, the source and never invent a first reply", () => {
    const [row] = buildEnquiries([enquiry({ title: "Maldives honeymoon" })]);
    expect(row).toMatchObject({ trip: "Maldives honeymoon", cameInBy: "Instagram", firstReplyMinutes: null, status: "New" });
    expect(buildEnquiries([enquiry({ title: null, destination: "Cancun" })])[0].trip).toBe("Cancun");
    expect(buildEnquiries([enquiry({ leadSource: "SHOP" })])[0].cameInBy).toBeNull();
    expect(distinctCameInBy(["INSTAGRAM", "SHOP", "INSTAGRAM", "WHATSAPP"])).toEqual(["Instagram", "WhatsApp"]);
  });
});

describe("quotes and bookings", () => {
  const q = (over: Partial<QuoteRow> = {}): QuoteRow => ({ id: "q", at: NOW, clientName: "Ryan", title: "Algarve", nights: 7, price: 2380, profit: 226, accepted: false, viewed: false, ...over });

  it("Accepted beats Viewed beats Sent", () => {
    expect(quoteStatus(q({ accepted: true, viewed: true }))).toBe("Accepted");
    expect(quoteStatus(q({ viewed: true }))).toBe("Viewed");
    expect(quoteStatus(q())).toBe("Sent");
    expect(buildQuotes([q()])[0]).toMatchObject({ trip: "Algarve · 7 nights", price: 2380, profit: 226 });
  });

  it("describes the payment from the real money", () => {
    const base = { legacyTick: false, dueDate: "2026-12-19" };
    expect(paymentText({ ...base, totalPence: 345000, paidPence: 345000 })).toBe("Paid in full");
    expect(paymentText({ ...base, totalPence: 345000, paidPence: 0, legacyTick: true })).toBe("Paid in full");
    expect(paymentText({ ...base, totalPence: 0, paidPence: 0 })).toBe("No price set");
    expect(paymentText({ ...base, totalPence: 345000, paidPence: 0 })).toBe("No payment yet");
    expect(paymentText({ ...base, totalPence: 345000, paidPence: 35000 })).toBe("Deposit £350 paid, £3,100 due Sat 19 Dec");
  });

  it("builds booking rows with the payment text", () => {
    const [b] = buildBookings([{ id: "b", at: NOW, clientName: "Priti", title: "Santorini", nights: 7, price: 3450, profit: 214, totalPence: 100, paidPence: 100, legacyTick: false, dueDate: "2026-12-19" }]);
    expect(b).toMatchObject({ trip: "Santorini · 7 nights", profit: 214, payment: "Paid in full" });
  });
});

describe("lost deals", () => {
  it("counts a deal once, keeping its furthest stage, oldest first, and never invents a reason", () => {
    const rows = buildLost([
      { id: "d1", at: new Date("2026-12-14T11:00:00Z"), clientName: "Gemma", kind: "Enquiry", title: null },
      { id: "d1", at: new Date("2026-12-14T11:05:00Z"), clientName: "Gemma", kind: "Quote", title: "Dubai" },
      { id: "d2", at: new Date("2026-12-14T09:00:00Z"), clientName: "Dean", kind: "Enquiry", title: null },
    ]);
    expect(rows.map((r) => r.clientName)).toEqual(["Dean", "Gemma"]);
    expect(rows[1]).toMatchObject({ what: "Quote, Dubai", reason: null });
    expect(rows[0].what).toBe("Enquiry");
  });
});

describe("timeline", () => {
  it("is newest first and names each event", () => {
    const enquiries = buildEnquiries([enquiry({ at: new Date("2026-12-14T08:52:00Z") })]);
    const quotes = buildQuotes([{ id: "q", at: new Date("2026-12-14T09:15:00Z"), clientName: "Ryan", title: "Algarve", nights: 7, price: 2380, profit: 226, accepted: false, viewed: false }]);
    const lost = buildLost([{ id: "d", at: new Date("2026-12-14T10:00:00Z"), clientName: "Dean", kind: "Quote", title: null }]);
    const events = buildTimeline(enquiries, quotes, [], lost);
    expect(events.map((e) => e.kind)).toEqual(["lost", "quote", "enquiry"]);
    expect(events[1].text).toBe("Sent a quote to Ryan: Algarve · 7 nights, £2,380");
    expect(events[2].text).toBe("New enquiry from Laura Kent (Maldives, Instagram)");
  });
});

describe("tasks and tickets", () => {
  it("marks overdue items with whole London days late, most late first, undated last", () => {
    const work = buildTasks(
      [
        { id: "t1", title: "Today", dueAt: new Date("2026-12-14T18:00:00Z") },
        { id: "t2", title: "Late 3", dueAt: new Date("2026-12-11T09:00:00Z") },
        { id: "t3", title: "No date", dueAt: null },
        { id: "t4", title: "Earlier today", dueAt: new Date("2026-12-14T08:00:00Z") },
      ],
      NOW,
    );
    expect(work.items.map((i) => [i.id, i.daysLate])).toEqual([["t2", 3], ["t4", 1], ["t1", 0], ["t3", 0]]);
    expect(work).toMatchObject({ open: 4, overdue: 2 });
  });

  it("keeps when a ticket was opened", () => {
    const work: AgentBriefWork = buildTickets([{ id: "k1", title: "Seat request", status: "In Progress", dueAt: null, openedAt: new Date("2026-12-12T10:00:00Z") }], NOW);
    expect(work.items[0]).toMatchObject({ openedAt: "2026-12-12T10:00:00.000Z", status: "In Progress", daysLate: 0 });
  });
});

function dep(over: Partial<DepartureRow> & { bookingId: string }): DepartureRow {
  return {
    transactionId: "t", clientId: "c", clientName: "Client", leadPassenger: "", travelDate: "2026-12-16", nights: 7, travellers: 2, title: "Tenerife", destination: null,
    operatorName: null, operatorLogoUrl: null, haysRef: "H", supplierRef: "",
    checks: { checkIn: false, ticketsInHouse: true, passportInfo: true, ticketsPickUp: false, completed: false, fullyPaid: false },
    lastChange: null, finalBalanceDate: "2026-12-10", effectiveDue: "2026-12-10", paidVia: null, owing: true, dueNow: false, ...over,
  } as DepartureRow;
}

describe("departures", () => {
  it("keeps only this person's bookings in the next 7 days, soonest first, with what is missing", () => {
    const rows = [
      dep({ bookingId: "a", travelDate: "2026-12-16" }),
      dep({ bookingId: "b", travelDate: "2026-12-15", checks: { checkIn: false, ticketsInHouse: false, passportInfo: false, ticketsPickUp: false, completed: false, fullyPaid: false } }),
      dep({ bookingId: "x", travelDate: "2026-12-15" }),
      dep({ bookingId: "far", travelDate: "2026-12-30" }),
      dep({ bookingId: "past", travelDate: "2026-12-13" }),
    ];
    const out = buildDepartures(rows, new Set(["a", "b", "far", "past"]), "2026-12-14");
    expect(out.map((d) => d.bookingId)).toEqual(["b", "a"]);
    expect(out[0].missing).toEqual(["passports", "tickets"]);
    expect(out[1].missing).toEqual([]);
  });
});

function core(over: Partial<CoreRow> & { bookingId: string }): CoreRow {
  return {
    transactionId: "t", clientId: "c", orgId: "o", branchId: null, isLive: true, firstName: "Ben", surename: "Thornton", destination: "New York", haysRef: "HAY10431",
    passengers: 2, agentId: "u", agentName: "Sam", travelDate: "2026-12-30", createdDay: null, defaultDue: "2026-12-05", overrideDue: null, effectiveDue: "2026-12-05",
    daysToDue: -9, daysToTravel: 16, totalPence: 100000, paidPence: 40000, walletPence: 0, legacyTick: false, legacyTickByName: null, legacyTickAt: null, cycle: 0,
    sentInCycle: 0, shopPhone: null, orgName: null, ...over,
  };
}

describe("payments to chase", () => {
  it("shows pounds still to pay with days overdue, only what is due by the week end", () => {
    const rows = [
      core({ bookingId: "overdue" }),
      core({ bookingId: "week", effectiveDue: "2026-12-18", totalPence: 60000, paidPence: 0 }),
      core({ bookingId: "later", effectiveDue: "2027-01-10" }),
      core({ bookingId: "paid", totalPence: 100000, paidPence: 100000 }),
      core({ bookingId: "ticked", legacyTick: true }),
      core({ bookingId: "noprice", totalPence: 0, paidPence: 0 }),
    ];
    const out = buildPayments(rows, "2026-12-14", "2026-12-20");
    expect(out.map((p) => p.bookingId)).toEqual(["overdue", "week"]);
    expect(out[0]).toMatchObject({ amount: 600, daysOverdue: 9, clientName: "Ben Thornton", trip: "New York", haysRef: "HAY10431" });
    expect(out[1]).toMatchObject({ amount: 600, daysOverdue: -4 });
  });
});

describe("points", () => {
  const target = { target: 3000, percent: 50, toGo: 1500, perDay: 100, workingDaysLeft: 15 };
  const empty = { day: "today" as const, firstName: "Sam", monthName: "December", todayYmd: "2026-12-14", enquiries: [], quotes: [], bookings: [], tasks: buildTasks([], NOW), tickets: buildTickets([], NOW), payments: [], departures: [], target };

  it("asks for a check in when nothing happened, and always ends with the target", () => {
    const pts = buildPoints(empty);
    expect(pts.map((p) => p.kind)).toEqual(["Check in", "Target"]);
    expect(pts[0].text).toContain("Check Sam has work coming in");
    expect(pts[1].text).toBe("£1,500 to reach Sam’s £3,000 target: about £100 a day.");
  });

  it("has no Speed point, whatever the day", () => {
    const pts = buildPoints({ ...empty, enquiries: buildEnquiries([enquiry()]) });
    expect(pts.some((p) => (p.kind as string) === "Speed")).toBe(false);
  });

  it("builds win, overdue, money, travel and follow up from real figures", () => {
    const bookings = buildBookings([{ id: "b", at: NOW, clientName: "Priti Desai", title: null, nights: null, price: 3450, profit: 214, totalPence: 1, paidPence: 1, legacyTick: false, dueDate: "2026-12-19" }]);
    const quotes = buildQuotes([{ id: "q", at: NOW, clientName: "Ryan Cooper", title: null, nights: null, price: 2380, profit: 226, accepted: false, viewed: false }]);
    const tasks = buildTasks([{ id: "t", title: "Call Laura back", dueAt: new Date("2026-12-11T09:00:00Z") }], NOW);
    const payments = buildPayments([core({ bookingId: "p" })], "2026-12-14", "2026-12-20");
    const departures = buildDepartures([dep({ bookingId: "d", checks: { checkIn: false, ticketsInHouse: true, passportInfo: false, ticketsPickUp: false, completed: false, fullyPaid: false } })], new Set(["d"]), "2026-12-14");
    const pts = buildPoints({ ...empty, bookings, quotes, tasks, payments, departures });
    expect(pts.map((p) => p.kind)).toEqual(["Win", "Overdue", "Money", "Travel", "Target"]);
    expect(pts[0].text).toBe("Booked Priti Desai today, £214 profit.");
    expect(pts[1].text).toBe("1 overdue: Call Laura back.");
    expect(pts[2].text).toBe("Ben Thornton’s £600 balance is 9 days overdue.");
    expect(pts[3].text).toBe("Client (Wed 16 Dec): passport missing.");
    // quotes but a booking too: no follow up
    expect(pts.some((p) => p.kind === "Follow up")).toBe(false);
    const follow = buildPoints({ ...empty, quotes });
    expect(follow.find((p) => p.kind === "Follow up")?.text).toBe("£226 of profit in quotes from today. Agree when to chase Ryan Cooper.");
  });

  it("drops the per-day clause when no working days are left", () => {
    expect(buildPoints({ ...empty, target: { ...target, perDay: null } }).at(-1)?.text).toBe("£1,500 to reach Sam’s £3,000 target.");
  });

  it("says the target is reached, and skips it when none is set", () => {
    expect(buildPoints({ ...empty, target: { ...target, toGo: 0, perDay: null } }).at(-1)?.text).toBe("December target reached. Talk about a stretch.");
    expect(buildPoints({ ...empty, target: { target: null, percent: null, toGo: 0, perDay: null, workingDaysLeft: 0 } }).some((p) => p.kind === "Target")).toBe(false);
  });

  it("talks about yesterday on the yesterday brief", () => {
    expect(buildPoints({ ...empty, day: "yesterday" })[0].text).toContain("yesterday");
  });
});

describe("who the person is", () => {
  it("labels the role by the highest membership, homeworker first", () => {
    expect(roleLabel(["agent", "branch_manager"], false)).toBe("Manager");
    expect(roleLabel(["org_admin"], false)).toBe("Owner");
    expect(roleLabel(["agent"], false)).toBe("Agent");
    expect(roleLabel(["agent"], true)).toBe("Homeworker");
    expect(baseLabel(["Houghton", "Durham"], false)).toBe("Houghton and Durham");
    expect(baseLabel([], true)).toBe("Works from home");
    expect(baseLabel([], false)).toBe("No branch");
    expect(averagePerBooking(1000, 4)).toBe(250);
    expect(averagePerBooking(0, 0)).toBeNull();
  });
});
