import type {
  AgentBriefBooking,
  AgentBriefDeparture,
  AgentBriefEnquiry,
  AgentBriefEnquiryStatus,
  AgentBriefEvent,
  AgentBriefLost,
  AgentBriefPayment,
  AgentBriefPoint,
  AgentBriefQuote,
  AgentBriefQuoteStatus,
  AgentBriefWork,
  AgentBriefWorkItem,
  BriefDay,
  BriefMissing,
  BriefTarget,
} from "@shared/agent-brief/agent-brief.contract";
import { AGENT_BRIEF_DEPARTURE_DAYS } from "@shared/agent-brief/agent-brief.contract";
import { ukDateString } from "../../utils/london-dates";
import type { DepartureRow } from "../departures/departures.types";
import type { CoreRow } from "../balances/balances.types";
import { addDaysYmd, daysBetweenYmd, missingFor } from "../daily-brief/daily-brief.math";
import type {
  BookingRow,
  EnquiryRow,
  LostRow,
  OpenTaskRow,
  OpenTicketRow,
  QuoteRow,
} from "./agent-brief.types";

// ─── Words ────────────────────────────────────────────────────────────────

function pounds(value: number): string {
  return `£${Math.round(value).toLocaleString("en-GB")}`;
}

function plural(n: number, one: string, many: string = `${one}s`): string {
  return n === 1 ? one : many;
}

function listOf(items: string[]): string {
  if (items.length <= 1) return items.join("");
  return `${items.slice(0, -1).join(", ")} and ${items[items.length - 1]}`;
}

/** "Sat 19 Dec" for a YYYY-MM-DD date. */
export function shortDate(ymd: string): string {
  const parts: Record<string, string> = {};
  for (const p of new Intl.DateTimeFormat("en-GB", { timeZone: "UTC", weekday: "short", day: "numeric", month: "short" }).formatToParts(new Date(`${ymd}T12:00:00Z`))) {
    if (p.type !== "literal") parts[p.type] = p.value;
  }
  return `${parts.weekday} ${parts.day} ${parts.month}`;
}

/**
 * The lead-source enum in friendly words; null when the deal has none. SHOP is the column's default, so it cannot be told
 * from "never set": it counts as not tracked yet.
 */
const CAME_IN_BY: Record<string, string> = {
  FACEBOOK: "Facebook",
  WHATSAPP: "WhatsApp",
  INSTAGRAM: "Instagram",
  PHONE_ENQUIRY: "Phone",
};

export function cameInByLabel(leadSource: string | null): string | null {
  if (!leadSource) return null;
  return CAME_IN_BY[leadSource] ?? null;
}

/** "Algarve · 7 nights"; the title alone when there is no night count. */
export function tripLabel(title: string | null, nights: number | null): string | null {
  const t = title?.trim() || null;
  if (!t) return null;
  return nights && nights > 0 ? `${t} · ${nights} ${plural(nights, "night")}` : t;
}

// ─── Day lists ────────────────────────────────────────────────────────────

/** Derived from real state, strongest first: lost, booked, a call back that is due, quoted, new, else contacted. */
export function enquiryStatus(r: EnquiryRow): AgentBriefEnquiryStatus {
  if (r.lost) return "Lost";
  if (r.hasBooking) return "Booked";
  if (r.callBackDue) return "Call back due";
  if (r.hasQuote) return "Quote sent";
  if (r.stage === null || r.stage === "NEW_LEAD") return "New";
  return "Contacted";
}

export function buildEnquiries(rows: EnquiryRow[]): AgentBriefEnquiry[] {
  return rows.map((r) => ({
    id: r.id,
    at: r.at.toISOString(),
    clientName: r.clientName,
    trip: r.title?.trim() || r.destination?.trim() || null,
    cameInBy: cameInByLabel(r.leadSource),
    firstReplyMinutes: null,
    status: enquiryStatus(r),
  }));
}

/** Accepted (the agent marked it, or the customer accepted) beats Viewed beats Sent. */
export function quoteStatus(r: QuoteRow): AgentBriefQuoteStatus {
  if (r.accepted) return "Accepted";
  return r.viewed ? "Viewed" : "Sent";
}

export function buildQuotes(rows: QuoteRow[]): AgentBriefQuote[] {
  return rows.map((r) => ({
    id: r.id,
    at: r.at.toISOString(),
    clientName: r.clientName,
    trip: tripLabel(r.title, r.nights),
    price: r.price,
    profit: r.profit,
    status: quoteStatus(r),
  }));
}

/** How much of a booking has come in, in words. */
export function paymentText(r: Pick<BookingRow, "totalPence" | "paidPence" | "legacyTick" | "dueDate">): string {
  if (r.legacyTick || (r.totalPence > 0 && r.paidPence >= r.totalPence)) return "Paid in full";
  if (r.totalPence <= 0) return "No price set";
  if (r.paidPence <= 0) return "No payment yet";
  const remaining = (r.totalPence - r.paidPence) / 100;
  return `Deposit ${pounds(r.paidPence / 100)} paid, ${pounds(remaining)} due ${shortDate(r.dueDate)}`;
}

export function buildBookings(rows: BookingRow[]): AgentBriefBooking[] {
  return rows.map((r) => ({
    id: r.id,
    at: r.at.toISOString(),
    clientName: r.clientName,
    trip: tripLabel(r.title, r.nights),
    price: r.price,
    profit: r.profit,
    payment: paymentText(r),
  }));
}

const LOST_RANK: Record<LostRow["kind"], number> = { Booking: 3, Quote: 2, Enquiry: 1 };

/** A deal counts once even when its enquiry, quote and booking were all marked lost: the furthest stage is kept. */
export function buildLost(rows: LostRow[]): AgentBriefLost[] {
  const byDeal = new Map<string, LostRow>();
  for (const r of rows) {
    const existing = byDeal.get(r.id);
    if (!existing || LOST_RANK[r.kind] > LOST_RANK[existing.kind]) byDeal.set(r.id, r);
  }
  return [...byDeal.values()]
    .sort((a, b) => a.at.getTime() - b.at.getTime())
    .map((r) => ({
      id: r.id,
      at: r.at.toISOString(),
      clientName: r.clientName,
      what: r.title?.trim() ? `${r.kind}, ${r.title.trim()}` : r.kind,
      reason: null,
    }));
}

/** The friendly "came in by" words of lead-source values, each once; values that are not tracked are left out. */
export function distinctCameInBy(leadSources: string[]): string[] {
  return [...new Set(leadSources.flatMap((s) => cameInByLabel(s) ?? []))];
}

/** Newest first. */
export function buildTimeline(
  enquiries: AgentBriefEnquiry[],
  quotes: AgentBriefQuote[],
  bookings: AgentBriefBooking[],
  lost: AgentBriefLost[],
): AgentBriefEvent[] {
  const events: AgentBriefEvent[] = [
    ...enquiries.map((e): AgentBriefEvent => ({
      at: e.at,
      kind: "enquiry",
      text: `New enquiry from ${e.clientName}${e.trip || e.cameInBy ? ` (${[e.trip, e.cameInBy].filter(Boolean).join(", ")})` : ""}`,
    })),
    ...quotes.map((q): AgentBriefEvent => ({
      at: q.at,
      kind: "quote",
      text: `Sent a quote to ${q.clientName}${q.trip ? `: ${q.trip}` : ""}, ${pounds(q.price)}`,
    })),
    ...bookings.map((b): AgentBriefEvent => ({
      at: b.at,
      kind: "booking",
      text: `Booked ${b.clientName}${b.trip ? `: ${b.trip}` : ""}, ${pounds(b.profit)} profit`,
    })),
    ...lost.map((l): AgentBriefEvent => ({ at: l.at, kind: "lost", text: `Marked ${l.clientName} as lost` })),
  ];
  return events.sort((a, b) => b.at.localeCompare(a.at));
}

// ─── Tasks and tickets ────────────────────────────────────────────────────

function lateDays(dueAt: Date | null, now: Date): number {
  if (!dueAt || dueAt.getTime() >= now.getTime()) return 0;
  return Math.max(1, daysBetweenYmd(ukDateString(dueAt), ukDateString(now)));
}

function toWork(items: AgentBriefWorkItem[]): AgentBriefWork {
  const sorted = [...items].sort((a, b) => b.daysLate - a.daysLate || (a.dueAt ?? "9").localeCompare(b.dueAt ?? "9"));
  return { items: sorted, open: sorted.length, overdue: sorted.filter((i) => i.daysLate > 0).length };
}

export function buildTasks(rows: OpenTaskRow[], now: Date): AgentBriefWork {
  return toWork(rows.map((r) => ({ id: r.id, title: r.title, dueAt: r.dueAt?.toISOString() ?? null, openedAt: null, status: null, daysLate: lateDays(r.dueAt, now) })));
}

export function buildTickets(rows: OpenTicketRow[], now: Date): AgentBriefWork {
  return toWork(
    rows.map((r) => ({ id: r.id, title: r.title, status: r.status, dueAt: r.dueAt?.toISOString() ?? null, openedAt: r.openedAt?.toISOString() ?? null, daysLate: lateDays(r.dueAt, now) })),
  );
}

// ─── Departures and payments ──────────────────────────────────────────────

/** The person's departures from today up to and including today + 7 days, soonest first. */
export function buildDepartures(rows: DepartureRow[], bookingIds: Set<string>, todayYmd: string): AgentBriefDeparture[] {
  const last = addDaysYmd(todayYmd, AGENT_BRIEF_DEPARTURE_DAYS);
  return rows
    .filter((r) => bookingIds.has(r.bookingId) && r.travelDate >= todayYmd && r.travelDate <= last)
    .sort((a, b) => a.travelDate.localeCompare(b.travelDate) || a.clientName.localeCompare(b.clientName))
    .map((r) => ({
      bookingId: r.bookingId,
      date: r.travelDate,
      clientName: r.clientName,
      trip: r.title?.trim() || r.destination?.trim() || null,
      missing: missingFor(r),
    }));
}

/** Balances still owing whose due date is past or falls by the Sunday that closes this week; £ still to pay. */
export function buildPayments(rows: CoreRow[], todayYmd: string, weekEnd: string): AgentBriefPayment[] {
  return rows
    .filter((r) => r.isLive && !r.legacyTick && r.totalPence > 0 && r.paidPence < r.totalPence && r.effectiveDue <= weekEnd)
    .map((r): AgentBriefPayment => ({
      bookingId: r.bookingId,
      clientName: `${r.firstName} ${r.surename}`.trim(),
      trip: r.destination,
      haysRef: r.haysRef,
      amount: (r.totalPence - r.paidPence) / 100,
      dueDate: r.effectiveDue,
      daysOverdue: daysBetweenYmd(r.effectiveDue, todayYmd),
    }))
    .sort((a, b) => a.dueDate.localeCompare(b.dueDate) || a.clientName.localeCompare(b.clientName));
}

const MISSING_WORDS: Record<BriefMissing, string> = { passports: "passport missing", tickets: "tickets missing", balance: "balance overdue" };

export function missingWords(missing: BriefMissing[]): string {
  return missing.map((m) => MISSING_WORDS[m]).join(", ");
}

// ─── 1-to-1 points ────────────────────────────────────────────────────────

export interface PointsInput {
  day: BriefDay;
  firstName: string;
  monthName: string;
  todayYmd: string;
  enquiries: AgentBriefEnquiry[];
  quotes: AgentBriefQuote[];
  bookings: AgentBriefBooking[];
  tasks: AgentBriefWork;
  tickets: AgentBriefWork;
  payments: AgentBriefPayment[];
  departures: AgentBriefDeparture[];
  target: BriefTarget;
}

/**
 * Talking points from the person's real figures. There is no "Speed" point: first reply time is not tracked yet.
 * A kind with nothing to say produces no point.
 */
export function buildPoints(input: PointsInput): AgentBriefPoint[] {
  const out: AgentBriefPoint[] = [];
  const word = input.day === "today" ? "today" : "yesterday";
  const push = (key: string, kind: AgentBriefPoint["kind"], text: string) => out.push({ key, kind, text });

  if (input.enquiries.length === 0 && input.quotes.length === 0 && input.bookings.length === 0) {
    push("check-in", "Check in", `No enquiries, quotes or bookings ${word}. Check ${input.firstName} has work coming in and needs no help.`);
  }
  if (input.bookings.length > 0) {
    push("win", "Win", `Booked ${listOf(input.bookings.map((b) => b.clientName))} ${word}, ${pounds(input.bookings.reduce((s, b) => s + b.profit, 0))} profit.`);
  }
  const late = [...input.tasks.items, ...input.tickets.items].filter((i) => i.daysLate > 0);
  if (late.length > 0) {
    push("overdue", "Overdue", `${late.length} overdue: ${late.map((i) => i.title).join("; ")}.`);
  }
  const overduePayments = input.payments.filter((p) => p.daysOverdue > 0);
  if (overduePayments.length > 0) {
    push(
      "money",
      "Money",
      `${overduePayments.map((p) => `${p.clientName}’s ${pounds(p.amount)} balance is ${p.daysOverdue} ${plural(p.daysOverdue, "day")} overdue`).join(". ")}.`,
    );
  }
  const notReady = input.departures.filter((d) => d.missing.length > 0);
  if (notReady.length > 0) {
    push("travel", "Travel", `${notReady.map((d) => `${d.clientName} (${shortDate(d.date)}): ${missingWords(d.missing)}`).join(". ")}.`);
  }
  if (input.quotes.length > 0 && input.bookings.length === 0) {
    const quotedProfit = input.quotes.reduce((s, q) => s + q.profit, 0);
    push("follow-up", "Follow up", `${pounds(quotedProfit)} of profit in quotes from ${word}. Agree when to chase ${listOf(input.quotes.map((q) => q.clientName))}.`);
  }
  const t = input.target;
  if (t.target !== null) {
    push(
      "target",
      "Target",
      t.toGo > 0
        ? `${pounds(t.toGo)} to reach ${input.firstName}’s ${pounds(t.target)} target${t.perDay !== null ? `: about ${pounds(t.perDay)} a day` : ""}.`
        : `${input.monthName} target reached. Talk about a stretch.`,
    );
  }
  return out;
}

/** Month profit per booking; null when there is no booking. */
export function averagePerBooking(profit: number, bookings: number): number | null {
  return bookings > 0 ? profit / bookings : null;
}

// ─── Who the person is ────────────────────────────────────────────────────

const ROLE_RANK: Record<string, number> = { org_admin: 3, platform_admin: 3, branch_manager: 2, agent: 1, homeworker: 1 };

/** The highest-ranked membership decides the label shown under the name. */
export function roleLabel(roles: string[], isHomeworker: boolean): string {
  if (isHomeworker) return "Homeworker";
  const top = [...roles].sort((a, b) => (ROLE_RANK[b] ?? 0) - (ROLE_RANK[a] ?? 0))[0];
  if (top === "org_admin" || top === "platform_admin") return "Owner";
  if (top === "branch_manager") return "Manager";
  return "Agent";
}

export function baseLabel(branchNames: string[], isHomeworker: boolean): string {
  if (isHomeworker) return "Works from home";
  return branchNames.length > 0 ? listOf(branchNames) : "No branch";
}
