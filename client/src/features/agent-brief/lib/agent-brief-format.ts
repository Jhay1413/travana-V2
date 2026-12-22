import { gbp, plural } from "@/lib/money";
import { londonDayKey } from "@/lib/london-day";
import type {
  AgentBriefDeparture,
  AgentBriefEnquiryStatus,
  AgentBriefKpis,
  AgentBriefPayment,
  AgentBriefPointKind,
  AgentBriefPerson,
  AgentBriefQuoteStatus,
  AgentBriefStats,
  AgentBriefWorkItem,
  BriefDay,
  BriefMissing,
} from "../types";

export const NOT_TRACKED = "Not tracked yet";

/** The day from a location search string; anything but "yesterday" is today. */
export function parseDay(search: string): BriefDay {
  return new URLSearchParams(search).get("day") === "yesterday" ? "yesterday" : "today";
}

// ─── Dates and times ──────────────────────────────────────────────────────

const CLOCK = new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/London", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });

/** "09:41" London time of an ISO instant (or a date). */
export function londonTime(value: string | Date): string {
  return CLOCK.format(typeof value === "string" ? new Date(value) : value);
}

function utcNoon(ymd: string): Date {
  const [y, m, d] = ymd.slice(0, 10).split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d, 12));
}

function dateParts(ymd: string, opts: Intl.DateTimeFormatOptions): Record<string, string> {
  const p: Record<string, string> = {};
  for (const x of new Intl.DateTimeFormat("en-GB", { timeZone: "UTC", ...opts }).formatToParts(utcNoon(ymd))) {
    if (x.type !== "literal") p[x.type] = x.value;
  }
  return p;
}

/** "Sunday 13 December". */
export function longDayName(ymd: string): string {
  const p = dateParts(ymd, { weekday: "long", day: "numeric", month: "long" });
  return `${p.weekday} ${p.day} ${p.month}`;
}

/** "Fri 11 Dec". */
export function shortDayName(ymd: string): string {
  const p = dateParts(ymd, { weekday: "short", day: "numeric", month: "short" });
  return `${p.weekday} ${p.day} ${p.month}`;
}

/** "December" from a YYYY-MM key. */
export function monthName(monthKey: string): string {
  return dateParts(`${monthKey}-01`, { month: "long" }).month ?? "";
}

/** The London calendar day of an ISO instant. */
function dayKeyOf(iso: string): string {
  return londonDayKey(new Date(iso));
}

// ─── Header ───────────────────────────────────────────────────────────────

export function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  return ((parts[0]?.[0] ?? "") + (parts.length > 1 ? (parts[parts.length - 1]?.[0] ?? "") : "")).toUpperCase() || "?";
}

const AVATAR_COLOURS = ["#2D4262", "#B45309", "#047857", "#7C3AED", "#1D4ED8", "#BE185D"];

/** A steady colour per person (the design gives each person their own). */
export function avatarColour(id: string): string {
  let h = 0;
  for (const ch of id) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return AVATAR_COLOURS[h % AVATAR_COLOURS.length];
}

/** "Agent · Durham shop · online since: Not tracked yet" today, "... · Sunday 13 December" yesterday. */
export function headerLine(agent: AgentBriefPerson, day: BriefDay, date: string): string {
  const tail = day === "today" ? (agent.onlineSince ? `online since ${agent.onlineSince}` : `online since: ${NOT_TRACKED.toLowerCase()}`) : longDayName(date);
  return `${agent.role} · ${agent.base} · ${tail}`;
}

export function dayTitle(firstName: string, day: BriefDay): string {
  return day === "today" ? `${firstName}’s day so far` : `${firstName}’s day, yesterday`;
}

// ─── The five boxes under the header ──────────────────────────────────────

export interface TopBox {
  key: string;
  label: string;
  value: string;
  sub: string;
  subTone: "good" | "muted" | "amber";
  /** 0-100 when the box carries a progress bar. */
  bar: number | null;
}

export function topBoxes(k: AgentBriefKpis, day: BriefDay, firstName: string): TopBox[] {
  const t = k.target;
  const pct = t.percent === null ? 0 : Math.min(100, Math.round(t.percent));
  const month = monthName(k.monthKey);
  return [
    {
      key: "profit",
      label: day === "today" ? "Profit today" : "Profit yesterday",
      value: gbp(k.dayProfit),
      sub: k.dayBookings > 0 ? `From ${plural(k.dayBookings, "booking")}` : day === "today" ? "No bookings yet" : "No bookings",
      subTone: k.dayProfit > 0 ? "good" : "muted",
      bar: null,
    },
    { key: "last7", label: "Last 7 days", value: gbp(k.last7Profit), sub: "Profit", subTone: "muted", bar: null },
    { key: "month", label: "This month", value: gbp(k.monthProfit), sub: `${plural(k.monthBookings, "booking")} in ${month}`, subTone: "muted", bar: null },
    {
      key: "target",
      label: `${firstName}’s target`,
      value: t.target === null ? "No target" : `${pct}%`,
      sub:
        t.target === null
          ? "No target set"
          : t.toGo <= 0
            ? "Target reached"
            : `${gbp(t.toGo)} to go of ${gbp(t.target)}${t.perDay !== null ? ` · ${gbp(t.perDay)} a day` : ""}`,
      subTone: "amber",
      bar: t.target === null ? null : pct,
    },
    {
      key: "avg",
      label: "Average profit per booking",
      value: k.avgPerBooking === null ? "—" : gbp(k.avgPerBooking),
      sub: "This month",
      subTone: "muted",
      bar: null,
    },
  ];
}

// ─── The six small tiles ──────────────────────────────────────────────────

export interface StatTile {
  key: string;
  label: string;
  value: string;
  sub: string;
  subTone: "good" | "bad" | "muted";
  dot: string;
}

export function statTiles(s: AgentBriefStats, day: BriefDay, onlineSince: string | null): StatTile[] {
  return [
    { key: "enquiries", label: "New enquiries", value: String(s.enquiries), sub: s.enquiries === 0 ? "None" : s.enquirySources.length > 0 ? s.enquirySources.join(", ") : NOT_TRACKED, subTone: "muted", dot: "#3B82F6" },
    {
      key: "quotes",
      label: "Quotes sent",
      value: String(s.quotes),
      sub: s.quotes === 0 ? "None" : `${gbp(s.quotedValue)} quoted · ${gbp(s.quotedProfit)} profit`,
      subTone: "muted",
      dot: "#F59E0B",
    },
    { key: "bookings", label: "Bookings", value: String(s.bookings), sub: s.bookings === 0 ? "None" : `${gbp(s.bookedValue)} booked`, subTone: s.bookings > 0 ? "good" : "muted", dot: "#10B981" },
    { key: "lost", label: "Lost", value: String(s.lost), sub: s.lost === 0 ? "None" : `Reasons: ${NOT_TRACKED.toLowerCase()}`, subTone: s.lost > 0 ? "bad" : "muted", dot: "#9CA3AF" },
    { key: "reply", label: "First reply, average", value: "—", sub: NOT_TRACKED, subTone: "muted", dot: "#7C3AED" },
    {
      key: "messages",
      label: "Messages sent from Travana",
      value: String(s.messagesSent),
      sub: day === "today" ? `Online since: ${onlineSince ?? NOT_TRACKED}` : "Sent that day",
      subTone: "muted",
      dot: "#0E7490",
    },
  ];
}

// ─── Pills ────────────────────────────────────────────────────────────────

type Pill = { bg: string; fg: string };

const ENQUIRY_PILL: Record<AgentBriefEnquiryStatus, Pill> = {
  New: { bg: "#F1F4F8", fg: "#374151" },
  Contacted: { bg: "#E0E7FF", fg: "#3730A3" },
  "Call back due": { bg: "#FEE2E2", fg: "#B91C1C" },
  "Quote sent": { bg: "#FEF3C7", fg: "#92400E" },
  Booked: { bg: "#D1FAE5", fg: "#047857" },
  Lost: { bg: "#F1F4F8", fg: "#4B5563" },
};

const QUOTE_PILL: Record<AgentBriefQuoteStatus, Pill> = {
  Sent: { bg: "#E0E7FF", fg: "#3730A3" },
  Viewed: { bg: "#FEF3C7", fg: "#92400E" },
  Accepted: { bg: "#D1FAE5", fg: "#047857" },
};

export function enquiryPill(status: AgentBriefEnquiryStatus): Pill {
  return ENQUIRY_PILL[status];
}

export function quotePill(status: AgentBriefQuoteStatus): Pill {
  return QUOTE_PILL[status];
}

export const POINT_TAG: Record<AgentBriefPointKind, Pill> = {
  Win: { bg: "#D1FAE5", fg: "#047857" },
  Overdue: { bg: "#FEE2E2", fg: "#B91C1C" },
  Money: { bg: "#FEE2E2", fg: "#B91C1C" },
  Travel: { bg: "#FEF3C7", fg: "#92400E" },
  "Follow up": { bg: "#DBEAFE", fg: "#1D4ED8" },
  Target: { bg: "#FEF3C7", fg: "#92400E" },
  "Check in": { bg: "#E0E7FF", fg: "#3730A3" },
};

export const TIMELINE_DOT: Record<string, string> = { enquiry: "#3B82F6", quote: "#F59E0B", booking: "#10B981", lost: "#9CA3AF" };

// ─── Tasks and tickets ────────────────────────────────────────────────────

/** "Due Fri 11 Dec" / "Due today" for a task; "Opened today" / "Opened yesterday" / "Opened Sat 12 Dec" for a ticket. */
export function workSub(kind: "Task" | "Ticket", item: AgentBriefWorkItem, todayYmd: string, yesterdayYmd: string): string {
  if (kind === "Task") {
    if (!item.dueAt) return "No due date";
    const due = dayKeyOf(item.dueAt);
    return due === todayYmd ? "Due today" : `Due ${shortDayName(due)}`;
  }
  if (!item.openedAt) return item.dueAt ? `Due ${shortDayName(dayKeyOf(item.dueAt))}` : "Open";
  const opened = dayKeyOf(item.openedAt);
  if (opened === todayYmd) return "Opened today";
  if (opened === yesterdayYmd) return "Opened yesterday";
  return `Opened ${shortDayName(opened)}`;
}

export function lateLabel(daysLate: number): string {
  return `${daysLate} ${daysLate === 1 ? "day" : "days"} late`;
}

export function workSummary(open: number, overdue: number): string {
  return `${open} open${overdue > 0 ? ` · ${overdue} overdue` : ""}`;
}

// ─── Departures and payments ──────────────────────────────────────────────

const MISSING_TEXT: Record<BriefMissing, string> = { passports: "Passport missing", tickets: "Tickets missing", balance: "Balance overdue" };

export function departureStatus(d: AgentBriefDeparture): { text: string; ready: boolean } {
  return d.missing.length === 0 ? { text: "Ready", ready: true } : { text: d.missing.map((m) => MISSING_TEXT[m]).join(", "), ready: false };
}

/** "9 days overdue" / "Due today" / "Due Thu 17 Dec". */
export function paymentWhen(p: AgentBriefPayment, todayYmd: string): { text: string; overdue: boolean } {
  if (p.daysOverdue > 0) return { text: `${p.daysOverdue} ${p.daysOverdue === 1 ? "day" : "days"} overdue`, overdue: true };
  if (p.dueDate === todayYmd) return { text: "Due today", overdue: false };
  return { text: `Due ${shortDayName(p.dueDate)}`, overdue: false };
}

/** "Saved at 14:05. Only managers can see these." */
export function savedMessage(updatedAt: string | null): string {
  return updatedAt ? `Saved at ${londonTime(updatedAt)}. Only managers can see these.` : "";
}
