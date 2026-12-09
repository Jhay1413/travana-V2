/**
 * Seeding and hand-worked expectations for the money-first admin dashboard specs (admin-dashboard-money-first.spec.ts).
 *
 * Every seeded amount is a small whole number written next to the place it is created, and each one is recorded as a
 * "fact" (who, when, profit, sales, bookings). The expectations add facts up with the pinned London window helpers; none of
 * the app's dashboard maths is re-implemented here.
 */
import type { Page } from "@playwright/test";
import { ukAddDays, ukDateString, ukMonthEnd, ukStartOfDay, ukStartOfMonth, ukStartOfWeek, ukYearMonth } from "../../server/v2/utils/london-dates";
import { apiCreateClient, signIn } from "./deals";
import { londonAt } from "./london";
import { queryRows, seedMember, type DealsAgency } from "./seed";
import { seedBooking, seedUpsell, type Person, type WorkWorld } from "./work";

export const MIN = 60_000;
export const HOUR = 3_600_000;
export const DAY = 86_400_000;

export const gbp = (n: number) => new Intl.NumberFormat("en-GB", { style: "currency", currency: "GBP", maximumFractionDigits: 0 }).format(n);
export const gbp2 = (n: number) => new Intl.NumberFormat("en-GB", { style: "currency", currency: "GBP", minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(n);

/** One thing that earned money (a booking) or added to it (an upsell, bookings = 0). owner null = nobody on the team. */
export interface Fact {
  owner: string | null;
  at: Date;
  profit: number;
  sales: number;
  bookings: number;
}

export interface Windows {
  today: [Date, Date];
  week: [Date, Date];
  month: [Date, Date];
  prevMonth: [Date, Date];
}

/** The same half-open windows the dashboard uses: UK day, Monday-week up to the end of today, calendar month. */
export function windowsFor(now: Date): Windows {
  const t0 = ukStartOfDay(now);
  const tomorrow = ukAddDays(t0, 1);
  const monthStart = ukStartOfMonth(now);
  return {
    today: [t0, tomorrow],
    week: [ukStartOfWeek(now), tomorrow],
    month: [monthStart, ukMonthEnd(now)],
    prevMonth: [ukStartOfMonth(ukAddDays(monthStart, -1)), monthStart],
  };
}

export interface Totals {
  profit: number;
  sales: number;
  bookings: number;
}

/** Sum of the facts inside [from, to). `owner` undefined = everyone (including nobody-owned facts). */
export function sumFacts(facts: Fact[], range: [Date, Date], owner?: string | null): Totals {
  const hit = facts.filter((f) => f.at >= range[0] && f.at < range[1] && (owner === undefined || f.owner === owner));
  return {
    profit: hit.reduce((s, f) => s + f.profit, 0),
    sales: hit.reduce((s, f) => s + f.sales, 0),
    bookings: hit.reduce((s, f) => s + f.bookings, 0),
  };
}

export interface MoneyWorld {
  facts: Fact[];
  /** Shop staff whose name starts with "=" (the spreadsheet formula guard). */
  evil: Person & { name: string };
  /** Month profit targets that were written (whole pounds). */
  targets: { shop1: number; shop2: number; ann: number; sam: number; bea: number };
  /** The manager's own booking, which is nobody on the sales roster (no table row; it stays in the total). */
  unassignedBookingId: string;
  ids: { a1: string; a2: string; a3: string; a4: string; a5: string; b1: string; b2: string; h1: string };
  /** Names as they show on screen. */
  names: { ann: string; bea: string; sam: string; hana: string };
}

/** The people's names as `seedMember` / `workWorld` build them. */
export const NAMES = { ann: "Ann Agent", bea: "Bea Agentb", sam: "Sam Secondshop", hana: "Hana Homeworker" } as const;

/** Month targets, whole pounds. The org target is the two shop targets added together. */
export const TARGETS = { shop1: 4000, shop2: 1000, ann: 1000, sam: 100, bea: 500 } as const;

async function bookAs(
  page: Page,
  w: WorkWorld,
  who: Person,
  facts: Fact[],
  o: { title: string; pkg: number; transfer?: number; sales: number; at: Date },
): Promise<{ bookingId: string; transactionId: string }> {
  await signIn(page, who.email);
  const client = await apiCreateClient(page.request);
  const b = await seedBooking(
    page.request,
    { agency: w.agency, userId: who.id, clientId: client.id, clientSurname: "" },
    { title: o.title, packageCommission: o.pkg, transferCommission: o.transfer, salesPrice: o.sales, createdAt: o.at },
  );
  facts.push({ owner: who.id, at: o.at, profit: b.commission, sales: o.sales, bookings: 1 });
  return { bookingId: b.bookingId, transactionId: b.transactionId };
}

/**
 * Money across a whole agency (two shops, a homeworker, an unassigned booking, a foreign agency that must never show).
 * Leaves nobody signed in as the admin; the caller signs in.
 *
 *   Ann (shop 1):  A1 today 240 + 4 transfer (sales 2400) | A2 two days before this month 900 (9000), with an upsell
 *                  added today 30 (sales 60) | A3 in the month 100 (1000) | A4 Monday of this week 70 (700) |
 *                  A5 a week ago 100 (1000) | upsell added last month 99 (sales 198) | a deleted upsell 11 and an
 *                  inactive 500 booking, which never count.
 *   Sam (shop 2):  B1 today 60 (600) | B2 in the month 120 (1200)
 *   Hana (homeworker): H1 today 50 (500)
 *   Manager (nobody on the roster): M1 today 40 (400)
 *   Bea (shop 1) and the "=" person (shop 1): nothing.
 */
export async function seedMoneyWorld(page: Page, w: WorkWorld): Promise<MoneyWorld> {
  const now = new Date();
  const t0 = ukStartOfDay(now);
  const monthStart = ukStartOfMonth(now);
  const weekStart = ukStartOfWeek(now);
  const todayAt = new Date(t0.getTime() + 2 * HOUR);
  const aWeekAgo = londonAt(ukDateString(ukAddDays(t0, -7)), "12:00");
  const facts: Fact[] = [];

  const evilUser = await seedMember({ orgId: w.agency.orgId, branchId: w.agency.branchId, orgRole: "agent", firstName: "=HYPERLINK(1+1)", lastName: "Formula" });
  const evil = { id: evilUser.id, email: evilUser.email, name: "=HYPERLINK(1+1) Formula" };

  const a1 = await bookAs(page, w, w.agent, facts, { title: "Ann today", pkg: 240, transfer: 4, sales: 2400, at: todayAt });
  const a2 = await bookAs(page, w, w.agent, facts, { title: "Ann old", pkg: 900, sales: 9000, at: new Date(monthStart.getTime() - 2 * DAY) });
  const a3 = await bookAs(page, w, w.agent, facts, { title: "Ann month", pkg: 100, sales: 1000, at: new Date(monthStart.getTime() + 3 * HOUR) });
  const a4 = await bookAs(page, w, w.agent, facts, { title: "Ann Monday", pkg: 70, sales: 700, at: new Date(weekStart.getTime() + 4 * HOUR) });
  const a5 = await bookAs(page, w, w.agent, facts, { title: "Ann last week", pkg: 100, sales: 1000, at: aWeekAgo });
  // Upsells count on the day they were ADDED, on any booking.
  const u1At = new Date(t0.getTime() + 3 * HOUR);
  await seedUpsell(page.request, a2.bookingId, { commission: 30, salesPrice: 60, addedAt: u1At });
  facts.push({ owner: w.agent.id, at: u1At, profit: 30, sales: 60, bookings: 0 });
  const u2At = new Date(monthStart.getTime() - 5 * DAY);
  await seedUpsell(page.request, a1.bookingId, { commission: 99, salesPrice: 198, addedAt: u2At });
  facts.push({ owner: w.agent.id, at: u2At, profit: 99, sales: 198, bookings: 0 });
  const gone = await seedUpsell(page.request, a1.bookingId, { commission: 11, addedAt: todayAt });
  const del = await page.request.delete(`/api/v2/upsells/${gone}`);
  if (del.status() !== 200) throw new Error(`could not remove the throw-away upsell: ${del.status()}`);
  const inactive = await bookAs(page, w, w.agent, [], { title: "Ann inactive", pkg: 500, sales: 5000, at: todayAt });
  await queryRows(`update booking_table set is_active = false where id = $1`, [inactive.bookingId]);

  const b1 = await bookAs(page, w, w.agent2, facts, { title: "Sam today", pkg: 60, sales: 600, at: todayAt });
  const b2 = await bookAs(page, w, w.agent2, facts, { title: "Sam month", pkg: 120, sales: 1200, at: new Date(monthStart.getTime() + 4 * HOUR) });
  const h1 = await bookAs(page, w, w.homeworker, facts, { title: "Hana today", pkg: 50, sales: 500, at: todayAt });

  // A booking whose owner is not on the sales roster: made by an agent, then handed to the shop manager.
  const m1 = await bookAs(page, w, w.agent, [], { title: "Manager owned", pkg: 40, sales: 400, at: todayAt });
  await queryRows(`update transaction set user_id = $2 where id = $1`, [m1.transactionId, w.manager1.id]);
  facts.push({ owner: w.manager1.id, at: todayAt, profit: 40, sales: 400, bookings: 1 });

  // Another agency, same day: never shown.
  await signIn(page, w.foreign.agent.email);
  const fc = await apiCreateClient(page.request);
  const foreignAgency: DealsAgency = { ...w.agency, orgId: w.foreign.orgId, branchId: w.foreign.branchId };
  await seedBooking(page.request, { agency: foreignAgency, userId: w.foreign.agent.id, clientId: fc.id, clientSurname: "" }, { title: "Foreign today", packageCommission: 4000, createdAt: todayAt });

  const { year, month } = ukYearMonth(now);
  for (const [branchId, amount] of [
    [w.agency.branchId, TARGETS.shop1],
    [w.branch2Id, TARGETS.shop2],
  ] as const) {
    await queryRows(`insert into shop_target_table (branch_id, year, month, target_amount) values ($1, $2, $3, $4)`, [branchId, year, month, amount.toFixed(2)]);
  }
  for (const [userId, branchId, amount] of [
    [w.agent.id, w.agency.branchId, TARGETS.ann],
    [w.agent2.id, w.branch2Id, TARGETS.sam],
    [w.agentB.id, w.agency.branchId, TARGETS.bea],
  ] as const) {
    await queryRows(`insert into agent_target_table (branch_id, user_id, year, month, target_amount) values ($1, $2, $3, $4, $5)`, [branchId, userId, year, month, amount.toFixed(2)]);
  }

  return {
    facts,
    evil,
    targets: TARGETS,
    unassignedBookingId: m1.bookingId,
    ids: { a1: a1.bookingId, a2: a2.bookingId, a3: a3.bookingId, a4: a4.bookingId, a5: a5.bookingId, b1: b1.bookingId, b2: b2.bookingId, h1: h1.bookingId },
    names: NAMES,
  };
}

/** Working days (Mon-Sat, Sundays off, no bank holidays) from the London date `todayKey` to the end of its month, today included. Plain calendar counting. */
export function workingDaysLeftInMonth(todayKey: string): number {
  const [y, m, d] = todayKey.split("-").map(Number);
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  let n = 0;
  for (let day = d; day <= last; day += 1) {
    const dow = new Date(Date.UTC(y, m - 1, day)).getUTCDay();
    if (dow !== 0) n += 1;
  }
  return n;
}

const WEEKDAY_NAMES = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const MONTH_NAMES = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

/** "Tuesday 8 December 2026" from a YYYY-MM-DD, written from fixed names. */
export function longDateText(ymd: string): string {
  const [y, m, d] = ymd.split("-").map(Number);
  return `${WEEKDAY_NAMES[new Date(Date.UTC(y, m - 1, d)).getUTCDay()]} ${d} ${MONTH_NAMES[m - 1]} ${y}`;
}

export function weekdayName(ymd: string): string {
  const [y, m, d] = ymd.split("-").map(Number);
  return WEEKDAY_NAMES[new Date(Date.UTC(y, m - 1, d)).getUTCDay()];
}

export function monthName(ymd: string): string {
  return MONTH_NAMES[Number(ymd.slice(5, 7)) - 1];
}

/** Splits CSV text (RFC 4180, CRLF) into rows of cells. */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  for (let i = 0; i < text.length; i += 1) {
    const c = text[i];
    if (quoted) {
      if (c === '"' && text[i + 1] === '"') {
        cell += '"';
        i += 1;
      } else if (c === '"') quoted = false;
      else cell += c;
    } else if (c === '"') quoted = true;
    else if (c === ",") {
      row.push(cell);
      cell = "";
    } else if (c === "\r" && text[i + 1] === "\n") {
      row.push(cell);
      rows.push(row);
      row = [];
      cell = "";
      i += 1;
    } else cell += c;
  }
  if (cell !== "" || row.length > 0) {
    row.push(cell);
    rows.push(row);
  }
  return rows;
}

/** Percent of a target as the dashboard shows it: below target it is rounded DOWN (never 100% while something is to go), at or over it rounds normally. */
export function pctOfTarget(profit: number, target: number): number {
  if (!(target > 0)) return 0;
  const raw = Math.max(0, (profit / target) * 100);
  return profit < target ? Math.floor(raw) : Math.round(raw);
}

/**
 * Gives a booking a tour operator (booking.main_tour_operator_id) that the agency has linked with this many weeks before
 * departure for the final balance (org_tour_operator.balance_due_weeks). Test database only.
 */
export async function linkOperatorToBooking(orgId: string, bookingId: string, weeks: number, label: string): Promise<void> {
  const [op] = await queryRows<{ id: string }>(`insert into tour_operator_table (name) values ($1) returning id`, [`${label} ${Date.now().toString(36)}`]);
  await queryRows(`insert into org_tour_operator (org_id, tour_operator_id, commission_percentage, balance_due_weeks) values ($1, $2, '10.00', $3)`, [orgId, op.id, weeks]);
  await queryRows(`update booking_table set main_tour_operator_id = $1 where id = $2`, [op.id, bookingId]);
}
