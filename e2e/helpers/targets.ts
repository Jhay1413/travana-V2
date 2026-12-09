/**
 * Seeding and hand-worked expectations for the Targets page spec (e2e/dashboards/targets.spec.ts).
 *
 * Every booking and target is a small whole-number written next to the place it is created. Expected figures are summed from
 * those numbers here (and rounded the way the screen words them); none of the app's grid code is re-used. All dates are
 * relative to "now" in London, so the run does not depend on the day it happens on. The one thing a January run cannot do is
 * show a PAST month of the current year, so the past-month expectations are skipped then (`hasPast`).
 */
import type { Page } from "@playwright/test";
import { apiCreateClient, dataOf, signIn } from "./deals";
import { expect } from "./fixtures";
import { londonAt } from "./london";
import { queryRows } from "./seed";
import { seedBooking, workWorld, type Person, type WorkWorld } from "./work";

const pad = (n: number) => String(n).padStart(2, "0");

/** The London calendar date today, from the clock alone. */
export function londonNow(now = new Date()): { year: number; month: number; day: number; daysInMonth: number } {
  const parts = new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/London", year: "numeric", month: "numeric", day: "numeric" }).formatToParts(now);
  const get = (t: string) => Number(parts.find((p) => p.type === t)?.value);
  const year = get("year");
  const month = get("month");
  return { year, month, day: get("day"), daysInMonth: new Date(Date.UTC(year, month, 0)).getUTCDate() };
}

export const MONTH_FULL = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
export const MONTH_SHORT = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

export const sum = (a: readonly number[]): number => a.reduce((s, x) => s + x, 0);
export const zeros = (): number[] => Array<number>(12).fill(0);
/** 12 months with the same value in each. */
export const flat = (n: number): number[] => Array<number>(12).fill(n);

/** "£12,345". */
export const gbp = (n: number): string => `£${Math.round(n).toLocaleString("en-GB")}`;
/** The short grid figure: "£1.5k" from 1,000 up, "£640" below it. */
export const short = (n: number): string => (n >= 1000 ? `£${(n / 1000).toFixed(1)}k` : `£${Math.round(n)}`);

/* --------------------------------- the world --------------------------------- */

export type Kind = "shop" | "agent" | "homeworker";

export interface RowFacts {
  key: string;
  kind: Kind;
  name: string;
  branchId: string;
  userId: string | null;
  /** Booking + transfer commission that counts, per London month (index 0 = January), this year. */
  profit: number[];
  /** Bookings that count, per London month, this year. */
  bookings: number[];
  /** Saved targets this year / next year (12 whole numbers each). */
  profitTarget: number[];
  /** Worked out, never typed: profit target / this row's own average profit per booking over the last 12 months, rounded up. */
  bookingsTarget: number[];
  nextProfitTarget: number[];
  nextBookingsTarget: number[];
  /** Year figures worked out from the year's profit target as a whole (rounded up), this year and next. */
  bookingsYear: number;
  nextBookingsYear: number;
  /** Own average profit per booking over the last 12 months (all seeded bookings fall inside it) and how many were counted; null with none. */
  average: number | null;
  bookingsCounted: number;
}

export const rowKey = (kind: Kind, branchId: string, userId: string | null): string => `${kind}:${branchId}:${userId ?? ""}`;

export interface TargetsWorld {
  w: WorkWorld;
  year: number;
  /** Current London month 1..12, and the day and month length (for the "share of the month gone" the pace uses). */
  month: number;
  day: number;
  daysInMonth: number;
  /** A past month of this year exists (false in January). `pm` is the month before this one. */
  hasPast: boolean;
  pm: number;
  shop1: RowFacts;
  shop2: RowFacts;
  ann: RowFacts;
  bea: RowFacts;
  sam: RowFacts;
  hana: RowFacts;
  shop1Name: string;
  shop2Name: string;
  /** Every row seeded with facts, keyed by row key. */
  rows: Map<string, RowFacts>;
  /** Ids the excluded bookings were made with (they must never show). */
  excluded: { test: string; inactive: string; lost: string };
  /** A live booking on a deal switched off by a lost quote: it COUNTS (the booking itself is live). */
  switchedOff: string;
}

function blank(kind: Kind, name: string, branchId: string, userId: string | null): RowFacts {
  return {
    key: rowKey(kind, branchId, userId),
    kind,
    name,
    branchId,
    userId,
    profit: zeros(),
    bookings: zeros(),
    profitTarget: zeros(),
    bookingsTarget: zeros(),
    nextProfitTarget: zeros(),
    nextBookingsTarget: zeros(),
    bookingsYear: 0,
    nextBookingsYear: 0,
    average: null,
    bookingsCounted: 0,
  };
}

/** Bookings needed to make `profit` at `average` each, rounded up (0 stays 0): worked by hand here, not with the app's code. */
export const bookingsFor = (profit: number, average: number | null): number => (average === null || profit <= 0 ? 0 : Math.ceil(profit / average - 1e-9));

/** Fills a row's average and its worked-out bookings targets from its own seeded bookings and profit targets. */
export function deriveBookings(r: RowFacts): void {
  r.bookingsCounted = sum(r.bookings);
  r.average = r.bookingsCounted > 0 && sum(r.profit) > 0 ? sum(r.profit) / r.bookingsCounted : null;
  r.bookingsTarget = r.profitTarget.map((v) => bookingsFor(v, r.average));
  r.nextBookingsTarget = r.nextProfitTarget.map((v) => bookingsFor(v, r.average));
  r.bookingsYear = bookingsFor(sum(r.profitTarget), r.average);
  r.nextBookingsYear = bookingsFor(sum(r.nextProfitTarget), r.average);
}

export async function insertShopTarget(branchId: string, year: number, months: number[]): Promise<void> {
  for (const [i, v] of months.entries()) {
    if (v > 0) await queryRows(`insert into shop_target_table (branch_id, year, month, target_amount) values ($1, $2, $3, $4)`, [branchId, year, i + 1, v.toFixed(2)]);
  }
}

export async function insertAgentTarget(branchId: string, userId: string, year: number, months: number[], source: "admin" | "self" = "admin"): Promise<void> {
  for (const [i, v] of months.entries()) {
    if (v > 0) {
      await queryRows(
        `insert into agent_target_table (branch_id, user_id, year, month, target_amount, source, self_amount) values ($1, $2, $3, $4, $5, $6, $7)`,
        [branchId, userId, year, i + 1, v.toFixed(2), source, source === "self" ? v.toFixed(2) : null],
      );
    }
  }
}

interface BookingSpec {
  title: string;
  /** Package commission; with `transfer` the profit that counts is the two added together. */
  pkg: number;
  transfer?: number;
  month: number;
  lost?: boolean;
  exclude?: "test" | "inactive";
  /** The deal (transaction) is switched off, as a lost quote does; the booking itself stays live and counts. */
  dealOff?: boolean;
}

/**
 * Seeds the agency: two shops, agents, a homeworker, bookings (this year only) and targets.
 *
 * Bookings (profit that counts / bookings counted), `cur` = this month, `pm` = last month (only when it is still this year):
 *   Ann  (shop 1)  cur: 200, 1 booking   pm: 300, 1 booking
 *                  never counted: a LOST booking of 100 with a 20 transfer (LOST bookings are gone: they help nobody),
 *                  a test deal 999 and an inactive booking 888 (all this month)
 *   Sam  (shop 2)  cur: 50 + a live booking of 30 on a deal switched off by a lost quote = 80 (it counts), 2 bookings   pm: 80
 *   Hana (homeworker) cur: 40   pm: 60
 *   Bea, the managers and the admin: nothing.
 * Shop totals add their members: shop 1 cur 320 / pm 300, shop 2 cur 50 / pm 80 (the homeworker is not in a shop).
 *
 * Targets this year, per month (profit only: a bookings target is worked out, never typed): shop 1 1000; shop 2 500; Ann 500;
 * Sam 50; Hana 400 (her own, source "self"); Bea nothing.
 * Targets next year: shop 1 1000 with March 2000 (13,000); Ann 600; nobody else.
 * Bookings targets = profit target / the row's own average profit per booking over the last 12 months, rounded up
 * (Ann and shop 1: (200 + 300) / 2 bookings = 250 in a month that has a past month, else 200; Sam and shop 2: 65 or 50;
 * Hana: 50 or 40; Bea has no bookings, so no average and no bookings target). See `deriveBookings`.
 * Company target this year (shops + homeworkers) = 12,000 + 6,000 + 4,800 = 22,800; next year 13,000.
 */
export async function seedTargetsWorld(page: Page): Promise<TargetsWorld> {
  const w = await workWorld(page);
  const now = londonNow();
  const hasPast = now.month >= 2;
  const pm = now.month - 1;
  const [shopRows] = await Promise.all([queryRows<{ id: string; name: string }>(`select id, name from branches where id in ($1, $2)`, [w.agency.branchId, w.branch2Id])]);
  const nameOf = (id: string) => shopRows.find((r) => r.id === id)?.name ?? "";

  const shop1 = blank("shop", nameOf(w.agency.branchId), w.agency.branchId, null);
  const shop2 = blank("shop", nameOf(w.branch2Id), w.branch2Id, null);
  const ann = blank("agent", "Ann Agent", w.agency.branchId, w.agent.id);
  const bea = blank("agent", "Bea Agentb", w.agency.branchId, w.agentB.id);
  const sam = blank("agent", "Sam Secondshop", w.branch2Id, w.agent2.id);
  const hana = blank("homeworker", "Hana Homeworker", w.homeworker.branchId, w.homeworker.id);

  const clients = new Map<string, string>();
  let signedInAs: string | null = null; // signing in again as the same person is wasted time
  const seedFor = async (who: Person, owner: RowFacts, shop: RowFacts | null, spec: BookingSpec): Promise<string> => {
    if (signedInAs !== who.id) {
      await signIn(page, who.email);
      signedInAs = who.id;
    }
    let clientId = clients.get(who.id);
    if (!clientId) {
      clientId = (await apiCreateClient(page.request)).id;
      clients.set(who.id, clientId);
    }
    const when = spec.month === now.month ? new Date() : londonAt(`${now.year}-${pad(spec.month)}-10`, "12:00");
    const b = await seedBooking(
      page.request,
      { agency: w.agency, userId: who.id, clientId, clientSurname: "" },
      { title: spec.title, packageCommission: spec.pkg, transferCommission: spec.transfer, salesPrice: 1000, createdAt: when, clientId },
    );
    if (spec.lost) await queryRows(`update booking_table set booking_status = 'LOST' where id = $1`, [b.bookingId]);
    if (spec.exclude === "test") await queryRows(`update transaction set is_test = true where id = $1`, [b.transactionId]);
    if (spec.dealOff) await queryRows(`update transaction set is_active = false where id = $1`, [b.transactionId]);
    if (spec.exclude === "inactive") await queryRows(`update booking_table set is_active = false where id = $1`, [b.bookingId]);
    // LOST bookings never count towards a target result (profit or bookings), like the test / inactive ones.
    if (!spec.exclude && !spec.lost) {
      for (const r of shop ? [owner, shop] : [owner]) {
        r.profit[spec.month - 1] += spec.pkg + (spec.transfer ?? 0);
        r.bookings[spec.month - 1] += 1;
      }
    }
    return b.bookingId;
  };

  const cm = now.month;
  await seedFor(w.agent, ann, shop1, { title: "Ann cur one", pkg: 200, month: cm });
  const lost = await seedFor(w.agent, ann, shop1, { title: "Ann cur lost", pkg: 100, transfer: 20, month: cm, lost: true });
  const test = await seedFor(w.agent, ann, shop1, { title: "Ann test deal", pkg: 999, month: cm, exclude: "test" });
  const inactive = await seedFor(w.agent, ann, shop1, { title: "Ann inactive booking", pkg: 888, month: cm, exclude: "inactive" });
  await seedFor(w.agent2, sam, shop2, { title: "Sam cur", pkg: 50, month: cm });
  const switchedOff = await seedFor(w.agent2, sam, shop2, { title: "Sam switched-off deal", pkg: 30, month: cm, dealOff: true });
  await seedFor(w.homeworker, hana, null, { title: "Hana cur", pkg: 40, month: cm });
  if (hasPast) {
    await seedFor(w.agent, ann, shop1, { title: "Ann past", pkg: 300, month: pm });
    await seedFor(w.agent2, sam, shop2, { title: "Sam past", pkg: 80, month: pm });
    await seedFor(w.homeworker, hana, null, { title: "Hana past", pkg: 60, month: pm });
  }

  // Targets. Shops: profit months; March next year is the peak.
  shop1.profitTarget = flat(1000);
  shop1.nextProfitTarget = flat(1000).map((v, i) => (i === 2 ? 2000 : v));
  shop2.profitTarget = flat(500);
  ann.profitTarget = flat(500);
  ann.nextProfitTarget = flat(600);
  sam.profitTarget = flat(50);
  hana.profitTarget = flat(400);
  for (const r of [shop1, shop2, ann, bea, sam, hana]) deriveBookings(r);

  await insertShopTarget(shop1.branchId, now.year, shop1.profitTarget);
  await insertShopTarget(shop1.branchId, now.year + 1, shop1.nextProfitTarget);
  await insertShopTarget(shop2.branchId, now.year, shop2.profitTarget);
  await insertAgentTarget(ann.branchId, w.agent.id, now.year, ann.profitTarget);
  await insertAgentTarget(ann.branchId, w.agent.id, now.year + 1, ann.nextProfitTarget);
  await insertAgentTarget(sam.branchId, w.agent2.id, now.year, sam.profitTarget);
  await insertAgentTarget(hana.branchId, w.homeworker.id, now.year, hana.profitTarget, "self");

  const rows = new Map<string, RowFacts>();
  for (const r of [shop1, shop2, ann, bea, sam, hana]) rows.set(r.key, r);
  await signIn(page, w.admin.email);
  return { w, year: now.year, month: cm, day: now.day, daysInMonth: now.daysInMonth, hasPast, pm, shop1, shop2, ann, bea, sam, hana, shop1Name: shop1.name, shop2Name: shop2.name, rows, excluded: { test, inactive, lost }, switchedOff };
}

/* ------------------------------ hand expectations ------------------------------ */

/** Year to date: January up to and including this month. */
export const ytd = (actual: readonly number[], month: number): number => sum(actual.slice(0, month));

/** Where the target says the row should be today: the full months before this one plus this month's share (day / days in month). */
export function paceOf(target: readonly number[], t: Pick<TargetsWorld, "month" | "day" | "daysInMonth">): number {
  return sum(target.slice(0, t.month - 1)) + (target[t.month - 1] * t.day) / t.daysInMonth;
}

/** The "+12%" / "-96%" text the page shows for achieved against pace. */
export const signedPct = (ratio: number): string => `${ratio >= 1 ? "+" : ""}${Math.round((ratio - 1) * 100)}%`;

/** The proportional split "Last year +10%" makes: `total` shared in the shape of `shape`, rounding left over to December. */
export function proportional(total: number, shape: readonly number[]): number[] {
  const base = sum(shape);
  const months = shape.map((s) => Math.round((total * s) / base));
  months[11] += total - sum(months);
  return months;
}

/** The sum of the agency rows (shops + homeworkers) of a per-row array. */
export function agencySum(t: TargetsWorld, pick: (r: RowFacts) => number): number {
  return pick(t.shop1) + pick(t.shop2) + pick(t.hana);
}

/* --------------------------------- page drivers -------------------------------- */

export interface ApiGridRow {
  key: string;
  kind: Kind;
  name: string;
  memberCount: number | null;
  /** Shop rows: who the shop target is shared between. */
  sellers?: { userId: string; name: string }[];
  profit: {
    handSetMonths?: number[];
    target: number[] | null;
    actual: number[];
    stretchPercent: number | null;
    /** Homeworker rows only. */
    override?: { isOverridden: boolean; selfTotal: number | null; selfMonths: number[] | null; note: string | null };
  };
  bookings: {
    target: number[] | null;
    yearTarget: number | null;
    actual: number[];
    stretchPercent: number | null;
    average: { profitPerBooking: number | null; bookingsCounted: number; from: string; to: string };
  };
  bonus: { atTarget: number | null; atStretch: number | null } | null;
  /** Shop rows: 12 whole pounds, or null when not set. Other rows carry none. */
  breakEven?: number[] | null;
}

export interface ApiGrid {
  year: number;
  currentYear: number;
  currentMonth: number;
  rows: ApiGridRow[];
}

export async function gridApi(page: Page, year: number): Promise<ApiGrid> {
  return dataOf<ApiGrid>(await page.request.get(`/api/v2/targets/grid?year=${year}`));
}

/** Opens the page (any /agency/targets path) and waits until the hero, the grid and the history are drawn. */
export async function openTargets(page: Page, path = "/agency/targets"): Promise<void> {
  await page.goto(path);
  await expect(page.getByTestId("targets-grid")).toBeVisible();
  await expect(page.getByTestId("targets-kpis")).toBeVisible();
  await expect(page.getByTestId("targets-history-item").or(page.getByTestId("targets-history-empty"))).not.toHaveCount(0);
}

/** The editor after clicking Edit on a row of the grid. */
export async function editRow(page: Page, key: string): Promise<void> {
  await page.getByTestId(`targets-edit-${key}`).click();
  await expect(page.getByTestId("targets-editor")).toBeVisible();
  await expect(page.getByTestId(`targets-who-${key}`)).toHaveAttribute("aria-pressed", "true");
}

/** The 12 month inputs as numbers (an empty box reads 0). */
export async function editorMonths(page: Page): Promise<number[]> {
  const out: number[] = [];
  for (let m = 1; m <= 12; m += 1) out.push(Number((await page.getByTestId(`targets-month-${m}`).inputValue()) || "0"));
  return out;
}

export async function expectEditorMonths(page: Page, months: readonly number[]): Promise<void> {
  for (const [i, v] of months.entries()) {
    await expect(page.getByTestId(`targets-month-${i + 1}`), `month ${i + 1}`).toHaveValue(v ? String(v) : "");
  }
}

/** Types a whole number into an editor box the way a person would (select all, type). */
export async function typeInto(page: Page, testId: string, value: string): Promise<void> {
  const box = page.getByTestId(testId);
  await box.click();
  await box.fill(value);
}

export const SAVED_TEXT = "Saved. The month view now shows it.";

/* ------------------------------ break-even per shop ------------------------------ */

/** Break-even a month the seeded world gives shop 1 and shop 2 (see `seedBreakEvenWorld`). */
export const BE_SHOP1_MONTH = 750;
export const BE_SHOP2_MONTH = 250;

export async function insertShopBreakEven(branchId: string, year: number, months: number[]): Promise<void> {
  for (const [i, v] of months.entries()) {
    if (v > 0) await queryRows(`insert into shop_break_even_table (branch_id, year, month, amount) values ($1, $2, $3, $4)`, [branchId, year, i + 1, v.toFixed(2)]);
  }
}

/** The stored break-even months of a shop and year, January first. */
export async function shopBreakEvenRows(branchId: string, year: number): Promise<{ month: number; amount: number }[]> {
  const rows = await queryRows<{ month: number; amount: string }>(`select month, amount::text as amount from shop_break_even_table where branch_id = $1 and year = $2 order by month`, [branchId, year]);
  return rows.map((r) => ({ month: r.month, amount: Number(r.amount) }));
}

/**
 * Stores the stretch % a shop's profit row carries once anyone has saved it from the page (10, the editor's default).
 * seedTargetsWorld writes shop targets straight into shop_target_table and never a stretch, and the server's "a break-even-only
 * save leaves no target entry" check compares the stored stretch with the one sent: with none stored, the very first save
 * would also record a "target set" entry. Break-even specs start from a shop that has been saved before.
 */
export async function seedShopStretch(branchId: string, year: number, stretch = 10): Promise<void> {
  await queryRows(`insert into target_row_setting_table (branch_id, user_id, year, metric, stretch_percent) values ($1, null, $2, 'profit', $3)`, [branchId, year, stretch]);
}

/** The targets world with each shop's stretch stored for this year, and no break-even anywhere. */
export async function seedStretchedWorld(page: Page): Promise<TargetsWorld> {
  const t = await seedTargetsWorld(page);
  await seedShopStretch(t.shop1.branchId, t.year);
  await seedShopStretch(t.shop2.branchId, t.year);
  return t;
}

/** The stretched world plus a flat break-even this year: shop 1 750 a month (9,000), shop 2 250 a month (3,000); the Company row adds up to 12,000. */
export async function seedBreakEvenWorld(page: Page): Promise<TargetsWorld> {
  const t = await seedStretchedWorld(page);
  await insertShopBreakEven(t.shop1.branchId, t.year, flat(BE_SHOP1_MONTH));
  await insertShopBreakEven(t.shop2.branchId, t.year, flat(BE_SHOP2_MONTH));
  return t;
}
