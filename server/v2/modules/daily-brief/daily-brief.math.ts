import type {
  BriefAgentRow,
  BriefAgents,
  BriefCount,
  BriefCountKey,
  BriefDepartureDay,
  BriefDay,
  BriefFeedItem,
  BriefLateItem,
  BriefMeetingKind,
  BriefMeetingPoint,
  BriefMissing,
  BriefOpenOverdue,
  BriefPaymentRow,
  BriefPayments,
  BriefTarget,
} from "@shared/daily-brief/daily-brief.contract";
import { BRIEF_LATE_ITEMS_PER_AGENT, BRIEF_PAYMENT_ROWS_LIMIT } from "@shared/daily-brief/daily-brief.contract";
import { ukAddDays, ukDateString, ukStartOfDay, ukStartOfMonth } from "../../utils/london-dates";
import type { TeamRosterEntry } from "../organization-overview/organization-overview.types";
import type { DepartureRow } from "../departures/departures.types";
import {
  FEED_KIND_BY_ACTION,
  type BriefBookingAgent,
  type BriefDayBooking,
  type BriefFeedRow,
  type BriefLoadCount,
  type BriefOverdueRecord,
  type FeedAction,
} from "./daily-brief.types";

// ─── Dates ────────────────────────────────────────────────────────────────

export interface BriefWindows {
  /** UK date of the selected day, YYYY-MM-DD. */
  date: string;
  dayStart: Date;
  dayEnd: Date;
  /** Same weekday last week; up to the same time of day when the day is today. */
  prev: { from: Date; to: Date };
  /** The selected day and the six before it. */
  last7: { from: Date; to: Date };
  /** Month to date (to the end of the selected day). */
  month: { from: Date; to: Date };
  monthKey: string;
}

export function resolveWindows(day: BriefDay, now: Date): BriefWindows {
  const todayStart = ukStartOfDay(now);
  const dayStart = day === "today" ? todayStart : ukAddDays(todayStart, -1);
  const dayEnd = ukAddDays(dayStart, 1);
  return {
    date: ukDateString(dayStart),
    dayStart,
    dayEnd,
    prev: { from: ukAddDays(dayStart, -7), to: day === "today" ? ukAddDays(now, -7) : ukAddDays(dayEnd, -7) },
    last7: { from: ukAddDays(dayStart, -6), to: dayEnd },
    month: { from: ukStartOfMonth(dayStart), to: dayEnd },
    monthKey: ukDateString(dayStart).slice(0, 7),
  };
}

export function addDaysYmd(ymd: string, days: number): string {
  const d = new Date(`${ymd}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

export function daysBetweenYmd(from: string, to: string): number {
  return Math.round((Date.parse(`${to}T12:00:00Z`) - Date.parse(`${from}T12:00:00Z`)) / 86_400_000);
}

/** The Sunday that closes the week of `ymd` (the date itself when it is a Sunday). */
export function weekEndSunday(ymd: string): string {
  const dow = new Date(`${ymd}T12:00:00Z`).getUTCDay();
  return addDaysYmd(ymd, (7 - dow) % 7);
}

function pounds(value: number): string {
  return `£${Math.round(value).toLocaleString("en-GB")}`;
}

function plural(n: number, one: string, many: string = `${one}s`): string {
  return n === 1 ? one : many;
}

// ─── Targets ──────────────────────────────────────────────────────────────

/** A target of 0 (or less) means unset. */
export function buildTarget(target: number, monthProfit: number, workingDaysLeft: number): BriefTarget {
  const set = target > 0;
  const toGo = set ? Math.max(0, target - monthProfit) : 0;
  return {
    target: set ? target : null,
    percent: set ? (monthProfit / target) * 100 : null,
    toGo,
    perDay: set && workingDaysLeft > 0 ? toGo / workingDaysLeft : null,
    workingDaysLeft,
  };
}

// ─── Counts and agents ────────────────────────────────────────────────────

export interface DayCounts {
  enquiries: number;
  quotes: number;
  bookings: number;
  lost: number;
}

const ZERO_COUNTS: DayCounts = { enquiries: 0, quotes: 0, bookings: 0, lost: 0 };

export function mergeCounts(
  activity: Array<{ agentId: string; enquiries: number; quotesSent: number }>,
  bookings: Array<{ agentId: string | null; bookings: number }>,
  lost: Array<{ agentId: string | null; count: number }>,
): Map<string, DayCounts> {
  const out = new Map<string, DayCounts>();
  const slot = (id: string): DayCounts => {
    const existing = out.get(id) ?? { ...ZERO_COUNTS };
    out.set(id, existing);
    return existing;
  };
  for (const a of activity) {
    const s = slot(a.agentId);
    s.enquiries += a.enquiries;
    s.quotes += a.quotesSent;
  }
  for (const b of bookings) if (b.agentId) slot(b.agentId).bookings += b.bookings;
  for (const l of lost) if (l.agentId) slot(l.agentId).lost += l.count;
  return out;
}

function sumCounts(map: Map<string, DayCounts>): DayCounts {
  const total = { ...ZERO_COUNTS };
  for (const c of map.values()) {
    total.enquiries += c.enquiries;
    total.quotes += c.quotes;
    total.bookings += c.bookings;
    total.lost += c.lost;
  }
  return total;
}

const COUNT_KEYS: Array<{ key: BriefCountKey; field: keyof DayCounts }> = [
  { key: "enquiries", field: "enquiries" },
  { key: "quotes", field: "quotes" },
  { key: "bookings", field: "bookings" },
  { key: "lost", field: "lost" },
];

/**
 * The four cards. `current` is the view's own figures (every deal in the view's branches, whoever owns it), `agency` the
 * whole agency's; in the agency view they are the same map. `previous` (last week) is only given in the agency view.
 */
export function buildCounts(current: Map<string, DayCounts>, agency: Map<string, DayCounts>, previous: Map<string, DayCounts> | null): BriefCount[] {
  const mine = sumCounts(current);
  const agencyTotals = sumCounts(agency);
  const last = previous ? sumCounts(previous) : null;
  return COUNT_KEYS.map(({ key, field }) => ({
    key,
    value: mine[field],
    lastWeek: last ? last[field] : null,
    agencyTotal: agencyTotals[field],
  }));
}

function zeroOpenOverdue(): BriefOpenOverdue {
  return { open: 0, overdue: 0 };
}

function loadOf(loads: BriefLoadCount[], userId: string): BriefOpenOverdue {
  const l = loads.find((x) => x.userId === userId);
  return l ? { open: l.open, overdue: l.overdue } : zeroOpenOverdue();
}

/** "Homeworker" for a homeworker, else the branch name(s). */
function baseLabel(p: TeamRosterEntry): string {
  if (p.isHomeworker) return "Homeworker";
  return p.branches.length > 0 ? p.branches.map((b) => b.name).join(", ") : "No branch";
}

export function buildLateItems(records: BriefOverdueRecord[], userId: string, now: Date): BriefLateItem[] {
  const today = ukDateString(now);
  return records
    .filter((r) => r.userId === userId)
    .sort((a, b) => a.dueDate.getTime() - b.dueDate.getTime())
    .slice(0, BRIEF_LATE_ITEMS_PER_AGENT)
    .map((r) => ({
      id: r.id,
      kind: r.kind,
      title: r.title,
      // Whole London days past the due date; a task due earlier today is "0 days" late, shown as 1.
      daysLate: Math.max(1, daysBetweenYmd(ukDateString(r.dueDate), today)),
    }));
}

export function buildAgents(
  roster: TeamRosterEntry[],
  counts: Map<string, DayCounts>,
  taskLoads: BriefLoadCount[],
  ticketLoads: BriefLoadCount[],
  overdue: BriefOverdueRecord[],
  now: Date,
): BriefAgents {
  const rows = roster.map((p): BriefAgentRow => {
    const c = counts.get(p.id) ?? ZERO_COUNTS;
    return {
      id: p.id,
      name: p.name,
      avatarUrl: p.avatarUrl,
      base: baseLabel(p),
      enquiries: c.enquiries,
      quotes: c.quotes,
      bookings: c.bookings,
      lost: c.lost,
      tasks: loadOf(taskLoads, p.id),
      tickets: loadOf(ticketLoads, p.id),
      lateItems: buildLateItems(overdue, p.id, now),
    };
  });
  rows.sort((a, b) => b.bookings - a.bookings || b.quotes - a.quotes || a.name.localeCompare(b.name));
  const sum = (pick: (r: BriefAgentRow) => number) => rows.reduce((s, r) => s + pick(r), 0);
  return {
    rows,
    totals: {
      enquiries: sum((r) => r.enquiries),
      quotes: sum((r) => r.quotes),
      bookings: sum((r) => r.bookings),
      lost: sum((r) => r.lost),
      tasks: { open: sum((r) => r.tasks.open), overdue: sum((r) => r.tasks.overdue) },
      tickets: { open: sum((r) => r.tickets.open), overdue: sum((r) => r.tickets.overdue) },
    },
  };
}

// ─── Departures and payments ──────────────────────────────────────────────

export function missingFor(row: DepartureRow): BriefMissing[] {
  const out: BriefMissing[] = [];
  if (!row.checks.passportInfo) out.push("passports");
  if (!row.checks.ticketsInHouse) out.push("tickets");
  if (row.dueNow) out.push("balance");
  return out;
}

/** Departures from today up to and including today + days, grouped by travel date. */
export function buildDepartureDays(
  rows: DepartureRow[],
  agents: Map<string, BriefBookingAgent>,
  todayYmd: string,
  days: number,
): BriefDepartureDay[] {
  const last = addDaysYmd(todayYmd, days);
  const byDate = new Map<string, BriefDepartureDay>();
  for (const r of rows) {
    if (r.travelDate < todayYmd || r.travelDate > last) continue;
    const day = byDate.get(r.travelDate) ?? { date: r.travelDate, isToday: r.travelDate === todayYmd, trips: [] };
    day.trips.push({
      bookingId: r.bookingId,
      clientName: r.clientName,
      title: r.title,
      destination: r.destination,
      travellers: r.travellers,
      agentName: agents.get(r.bookingId)?.agentName ?? null,
      missing: missingFor(r),
    });
    byDate.set(r.travelDate, day);
  }
  const out = Array.from(byDate.values()).sort((a, b) => a.date.localeCompare(b.date));
  for (const d of out) d.trips.sort((a, b) => a.clientName.localeCompare(b.clientName));
  return out;
}

/**
 * Balances not paid in full (the shared Balances rule: checks.fullyPaid is derived) whose due date in force (a moved
 * date, else the operator-weeks date) is past or falls by the Sunday that closes this week.
 */
export function buildPayments(rows: DepartureRow[], agents: Map<string, BriefBookingAgent>, todayYmd: string): BriefPayments {
  const weekEnd = weekEndSunday(todayYmd);
  const due = rows
    .filter((r) => r.owing && r.travelDate >= todayYmd && r.effectiveDue <= weekEnd)
    .map((r): BriefPaymentRow => ({
      bookingId: r.bookingId,
      clientName: r.clientName,
      title: r.title,
      haysRef: r.haysRef,
      agentName: agents.get(r.bookingId)?.agentName ?? null,
      dueDate: r.effectiveDue,
      daysOverdue: daysBetweenYmd(r.effectiveDue, todayYmd),
    }))
    .sort((a, b) => a.dueDate.localeCompare(b.dueDate) || a.clientName.localeCompare(b.clientName));
  const overdue = due.filter((r) => r.daysOverdue > 0).length;
  return { overdue, dueByWeekEnd: due.length - overdue, weekEnd, rows: due.slice(0, BRIEF_PAYMENT_ROWS_LIMIT) };
}

// ─── Feed ─────────────────────────────────────────────────────────────────

function firstName(name: string | null): string {
  return name?.trim().split(/\s+/)[0] || "Someone";
}

export function feedText(row: BriefFeedRow): string {
  const who = firstName(row.actorName);
  const label = row.entityLabel?.trim() || null;
  switch (row.action as FeedAction) {
    case "enquiry.create":
      return `${who} logged a new enquiry`;
    case "message.quote_link":
      return `${who} sent a quote to a customer`;
    case "booking.create":
      return label ? `${who} made a booking (${label})` : `${who} made a booking`;
    case "deal.lost":
      return `${who} marked a deal as lost`;
    case "departure.paid":
      return `${who} ticked ${label ?? "a booking"} as fully paid`;
    case "balance.payment_recorded":
      return `${who} recorded a payment${label ? ` from ${label}` : ""}`;
    case "balance.due_moved":
      return `${who} moved a balance due date${label ? ` for ${label}` : ""}`;
    case "balance.reminder_sent":
      return `${who} sent a balance reminder${label ? ` to ${label}` : ""}`;
    default:
      return who;
  }
}

export function buildFeed(rows: BriefFeedRow[]): BriefFeedItem[] {
  return rows.flatMap((r) => {
    const kind = FEED_KIND_BY_ACTION[r.action as FeedAction];
    return kind ? [{ id: r.id, at: r.createdAt.toISOString(), kind, text: feedText(r) }] : [];
  });
}

// ─── Morning meeting ──────────────────────────────────────────────────────

export interface MeetingInput {
  day: BriefDay;
  todayYmd: string;
  monthName: string;
  wins: BriefDayBooking[];
  agentFirstNames: Map<string, string>;
  payments: BriefPaymentRow[];
  departures: BriefDepartureDay[];
  agents: BriefAgentRow[];
  /** Agents in scope with no sign-in today and no enquiries yesterday. Only filled when the day is today. */
  checkIn: Array<{ id: string; name: string }>;
  target: BriefTarget;
}

type Draft = Omit<BriefMeetingPoint, "ticked" | "tickedByName">;

const PER_KIND = 5;

function whenLabel(date: string, todayYmd: string): string {
  const n = daysBetweenYmd(todayYmd, date);
  if (n <= 0) return "today";
  if (n === 1) return "tomorrow";
  return `in ${n} days`;
}

function listOf(items: string[]): string {
  if (items.length <= 1) return items.join("");
  return `${items.slice(0, -1).join(", ")} and ${items[items.length - 1]}`;
}

/** The talking points, built from real figures only. Kinds with nothing to say produce no point. */
export function buildMeetingDrafts(input: MeetingInput): Draft[] {
  const out: Draft[] = [];
  const push = (key: string, kind: BriefMeetingKind, text: string) => out.push({ key, kind, text });

  for (const w of input.wins.slice(0, PER_KIND)) {
    const who = (w.agentId && input.agentFirstNames.get(w.agentId)) || "Someone";
    push(`win:${w.bookingId}`, "Win", `${who} booked ${w.clientName}${w.destination ? ` to ${w.destination}` : ""}: ${pounds(w.profit)} profit.`);
  }

  for (const p of input.payments.filter((r) => r.daysOverdue > 0).slice(0, PER_KIND)) {
    push(
      `money:${p.bookingId}`,
      "Money",
      `${p.clientName}'s balance is ${p.daysOverdue} ${plural(p.daysOverdue, "day")} overdue${p.agentName ? ` (${p.agentName})` : ""}.`,
    );
  }

  const notReady = input.departures.flatMap((d) => d.trips.filter((t) => t.missing.length > 0).map((t) => ({ date: d.date, trip: t })));
  for (const { date, trip } of notReady.slice(0, PER_KIND)) {
    push(
      `travel:${trip.bookingId}`,
      "Travel",
      `${trip.clientName} leaves ${whenLabel(date, input.todayYmd)} with ${listOf(trip.missing.map((m) => (m === "balance" ? "the balance" : m)))} still missing${trip.agentName ? ` (${trip.agentName})` : ""}.`,
    );
  }

  for (const a of input.agents.filter((r) => r.tasks.overdue + r.tickets.overdue > 0).slice(0, PER_KIND)) {
    const parts: string[] = [];
    if (a.tasks.overdue > 0) parts.push(`${a.tasks.overdue} overdue ${plural(a.tasks.overdue, "task")}`);
    if (a.tickets.overdue > 0) parts.push(`${a.tickets.overdue} overdue ${plural(a.tickets.overdue, "ticket")}`);
    push(`team:${a.id}`, "Team", `${a.name} has ${listOf(parts)}.`);
  }

  if (input.day === "today") {
    for (const p of input.checkIn.slice(0, PER_KIND)) {
      push(`checkin:${p.id}`, "Check in", `${p.name} has not signed in today and logged no enquiries yesterday.`);
    }
  }

  const t = input.target;
  if (t.target !== null) {
    const text =
      t.toGo <= 0
        ? `The ${input.monthName} target of ${pounds(t.target)} is already met.`
        : `${pounds(t.toGo)} to go to reach the ${pounds(t.target)} ${input.monthName} target${t.perDay !== null ? `, about ${pounds(t.perDay)} a working day` : ""}.`;
    push("target", "Target", text);
  }
  return out;
}

export function applyTicks(drafts: Draft[], ticks: Array<{ pointKey: string; tickedByName: string | null }>): BriefMeetingPoint[] {
  const byKey = new Map(ticks.map((t) => [t.pointKey, t] as const));
  return drafts.map((d) => {
    const tick = byKey.get(d.key);
    return { ...d, ticked: Boolean(tick), tickedByName: tick?.tickedByName ?? null };
  });
}
