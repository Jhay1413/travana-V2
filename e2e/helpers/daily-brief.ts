/**
 * Seeding and date text for the Daily Brief specs (e2e/daily-brief). Every seeded amount is a small whole number written
 * next to where it is created; the expectations add those facts up, none of the app's own maths is re-implemented.
 */
import type { Page } from "@playwright/test";
import { ukAddDays, ukDateString, ukStartOfDay } from "../../server/v2/utils/london-dates";
import { apiCreateClient, dataOf, signIn } from "./deals";
import { londonAt } from "./london";
import { queryRows } from "./seed";
import { seedBooking, workWorld, type Person, type SeededBooking, type WorkWorld } from "./work";

export const HOUR = 3_600_000;
export const DAY = 86_400_000;

export const gbp = (n: number) => new Intl.NumberFormat("en-GB", { style: "currency", currency: "GBP", maximumFractionDigits: 0 }).format(n);

function londonParts(d: Date, opts: Intl.DateTimeFormatOptions): Record<string, string> {
  const out: Record<string, string> = {};
  for (const p of new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/London", ...opts }).formatToParts(d)) if (p.type !== "literal") out[p.type] = p.value;
  return out;
}

/** "Monday 14 December" in London. */
export function longDay(d: Date): string {
  const p = londonParts(d, { weekday: "long", day: "numeric", month: "long" });
  return `${p.weekday} ${p.day} ${p.month}`;
}

export function weekdayOf(d: Date): string {
  return londonParts(d, { weekday: "long" }).weekday ?? "";
}

/** "Sun 20 Dec" for a YYYY-MM-DD. */
export function shortDay(ymd: string): string {
  const p = londonParts(new Date(`${ymd}T12:00:00Z`), { weekday: "short", day: "numeric", month: "short" });
  return `${p.weekday} ${p.day} ${p.month}`;
}

/** The Sunday that closes the London week of `now`. */
export function sundayOf(now: Date): string {
  const ymd = ukDateString(now);
  const dow = new Date(`${ymd}T12:00:00Z`).getUTCDay();
  return ukDateString(new Date(Date.parse(`${ymd}T12:00:00Z`) + ((7 - dow) % 7) * DAY));
}

/** London date `n` days from `now`. */
export const dayKey = (now: Date, n: number): string => ukDateString(ukAddDays(now, n));

export interface Fact {
  at: Date;
  profit: number;
}

export function sumFacts(facts: Fact[], from: Date, to: Date): number {
  return facts.filter((f) => f.at >= from && f.at < to).reduce((s, f) => s + f.profit, 0);
}

export interface BriefWorld {
  w: WorkWorld;
  now: Date;
  /** Ann (shop 1) booked today: profit 240, leaves in 3 days, balance long overdue, nothing ticked. */
  annToday: SeededBooking;
  /** Sam (shop 2) booked today: profit 60, leaves in 98 days so the final balance is due today. */
  samToday: SeededBooking;
  /** Ann booked yesterday (noon): profit 100. */
  annYesterday: SeededBooking;
  /** Ann booked the same weekday last week early in the morning: profit 90. */
  annLastWeek: SeededBooking;
  shop1Name: string;
  shop2Name: string;
  facts: Fact[];
}

export async function bookAs(
  page: Page,
  w: WorkWorld,
  who: Person,
  o: { title: string; pkg: number; at: Date; travelDate: string },
): Promise<SeededBooking> {
  await signIn(page, who.email);
  const client = await apiCreateClient(page.request);
  return seedBooking(page.request, { agency: w.agency, userId: who.id, clientId: client.id, clientSurname: "" }, {
    title: o.title,
    packageCommission: o.pkg,
    salesPrice: o.pkg * 10,
    createdAt: o.at,
    travelDate: o.travelDate,
  });
}

/** Two shops, a homeworker, every role, plus the four bookings above. Leaves the page signed in as the agency owner. */
export async function seedBriefWorld(page: Page): Promise<BriefWorld> {
  const w = await workWorld(page);
  const now = new Date();
  const yesterdayNoon = londonAt(dayKey(now, -1), "12:00");
  const lastWeekEarly = londonAt(dayKey(now, -7), "00:30");
  const annToday = await bookAs(page, w, w.agent, { title: "Brief Ann today", pkg: 240, at: now, travelDate: dayKey(now, 3) });
  const samToday = await bookAs(page, w, w.agent2, { title: "Brief Sam today", pkg: 60, at: now, travelDate: dayKey(now, 98) });
  const annYesterday = await bookAs(page, w, w.agent, { title: "Brief Ann yesterday", pkg: 100, at: yesterdayNoon, travelDate: dayKey(now, 120) });
  const annLastWeek = await bookAs(page, w, w.agent, { title: "Brief Ann last week", pkg: 90, at: lastWeekEarly, travelDate: dayKey(now, 120) });
  const [shop1] = await queryRows<{ name: string }>(`select name from branches where id = $1`, [w.agency.branchId]);
  const [shop2] = await queryRows<{ name: string }>(`select name from branches where id = $1`, [w.branch2Id]);
  await signIn(page, w.admin.email);
  return {
    w,
    now,
    annToday,
    samToday,
    annYesterday,
    annLastWeek,
    shop1Name: shop1.name,
    shop2Name: shop2.name,
    facts: [
      { at: now, profit: 240 },
      { at: now, profit: 60 },
      { at: yesterdayNoon, profit: 100 },
      { at: lastWeekEarly, profit: 90 },
    ],
  };
}

export interface BriefPayload {
  day: string;
  date: string;
  scope: string;
  scopes: Array<{ key: string; label: string }>;
  kpis: { day: { profit: number; bookings: number } };
  counts: Array<{ key: string; value: number; lastWeek: number | null; agencyTotal: number }>;
  agents: { rows: Array<{ id: string; bookings: number; tasks: { open: number; overdue: number } }> };
  meeting: { date: string; points: Array<{ key: string; kind: string; text: string; ticked: boolean; tickedByName: string | null }> };
  feed: Array<{ kind: string; text: string }>;
  departures: Array<{ date: string; trips: Array<{ bookingId: string; missing: string[] }> }>;
  payments: { overdue: number; dueByWeekEnd: number; rows: Array<{ bookingId: string; daysOverdue: number }> };
}

/** The brief as the page asks for it. */
export async function fetchBrief(page: Page, query: { day?: string; scope?: string } = {}): Promise<BriefPayload> {
  const params = new URLSearchParams({ day: query.day ?? "today", scope: query.scope ?? "agency" });
  return dataOf<BriefPayload>(await page.request.get(`/api/v2/daily-brief?${params.toString()}`), 200);
}

/** The start of the London day `n` days from now, for the facts' windows. */
export const startOfDay = (now: Date, n = 0): Date => ukAddDays(ukStartOfDay(now), n);
