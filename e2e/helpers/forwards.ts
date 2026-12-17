/**
 * Seeding and hand-worked expectations for the Forwards page specs (e2e/dashboards/forwards.spec.ts).
 *
 * Every booking is seeded with a payment date (travel date minus 56 days) and small whole-pound amounts, and is recorded as a
 * "fact". Expected figures are summed from the facts in the tests; none of the app's forwards maths is re-implemented here.
 * Calendar arithmetic is done on YYYY-MM-DD strings in UTC (no time zone, no clock change), and the spec pins it against
 * hand-worked answers.
 */
import type { Page } from "@playwright/test";
import { apiCreateClient, signIn } from "./deals";
import { setLegacyPaid } from "./balances";
import { queryRows } from "./seed";
import { seedBooking, seedUpsell, type Person, type WorkWorld } from "./work";

export const LEAD_DAYS = 56;

import { addDays, addMonths, dayOf, firstDay, lastDay, londonToday, monthLabel, monthName, rollingKeys, weekdayShort, listText } from "./forwards-dates";
export { addDays, addMonths, dayOf, firstDay, lastDay, londonToday, monthLabel, monthName, rollingKeys, weekdayShort, listText };

export const parseGbp = (text: string): number => Number(text.replace(/[^0-9.\-]/g, ""));

/* --------------------------------- seeding --------------------------------- */

export interface FwFact {
  bookingId: string;
  clientId: string;
  clientName: string;
  owner: Person;
  title: string;
  /** travel date - 56 days, YYYY-MM-DD. */
  payDate: string;
  travelDate: string;
  /** YYYY-MM. */
  payMonth: string;
  /** Package + line items + active upsell commission, as seeded. */
  commission: number;
  /** Booking sales + active upsell sales, as seeded. */
  sales: number;
  operatorId: string | null;
  paid: boolean;
  /** Left out of the forwards on purpose (LOST, test, inactive booking): never counted. */
  excluded: boolean;
}

export interface Seeder {
  page: Page;
  w: WorkWorld;
  facts: FwFact[];
  clients: Map<string, { id: string; name: string }>;
  signedInAs: string | null;
}

export function newSeeder(page: Page, w: WorkWorld): Seeder {
  return { page, w, facts: [], clients: new Map(), signedInAs: null };
}

/** An operator in the global catalogue. Its name is unique to the call so one spec's names never meet another's. */
export async function makeOperator(label: string): Promise<{ id: string; name: string }> {
  const name = `${label} ${Math.random().toString(36).slice(2, 8)}`;
  const [row] = await queryRows<{ id: string }>(`insert into tour_operator_table (name, code) values ($1, $2) returning id`, [name, "E2E"]);
  return { id: row.id, name };
}

export interface BookingOpts {
  title: string;
  /** The day the commission is paid; the travel date is this + 56 days. */
  pay: string;
  pkg: number;
  transfer?: number;
  sales?: number;
  operatorId?: string;
  /** An upsell added today on this booking. */
  upsell?: { commission: number; sales: number };
  /** A throw-away upsell, added and then removed: never counts. */
  removedUpsell?: number;
  exclude?: "lost" | "test" | "inactive" | "dealInactive";
}

async function actAs(s: Seeder, who: Person): Promise<{ id: string; name: string }> {
  if (s.signedInAs !== who.id) {
    await signIn(s.page, who.email);
    s.signedInAs = who.id;
  }
  let client = s.clients.get(who.id);
  if (!client) {
    const c = await apiCreateClient(s.page.request);
    client = { id: c.id, name: `${c.firstName} ${c.surename}` };
    s.clients.set(who.id, client);
  }
  return client;
}

/** Seeds one booking owned by `who` and records it. */
export async function addBooking(s: Seeder, who: Person, o: BookingOpts): Promise<FwFact> {
  const client = await actAs(s, who);
  const travelDate = addDays(o.pay, LEAD_DAYS);
  const sales = o.sales ?? 1000;
  const b = await seedBooking(
    s.page.request,
    { agency: s.w.agency, userId: who.id, clientId: client.id, clientSurname: "" },
    { title: o.title, packageCommission: o.pkg, transferCommission: o.transfer, salesPrice: sales, createdAt: new Date(), clientId: client.id, travelDate },
  );
  if (o.operatorId) await queryRows(`update booking_table set main_tour_operator_id = $2 where id = $1`, [b.bookingId, o.operatorId]);
  let commission = o.pkg + (o.transfer ?? 0);
  let totalSales = sales;
  if (o.upsell) {
    await seedUpsell(s.page.request, b.bookingId, { commission: o.upsell.commission, salesPrice: o.upsell.sales, addedAt: new Date() });
    commission += o.upsell.commission;
    totalSales += o.upsell.sales;
  }
  if (o.removedUpsell) {
    const id = await seedUpsell(s.page.request, b.bookingId, { commission: o.removedUpsell, addedAt: new Date() });
    const del = await s.page.request.delete(`/api/v2/upsells/${id}`);
    if (del.status() !== 200) throw new Error(`could not remove the throw-away upsell: ${del.status()}`);
  }
  if (o.exclude === "lost") await queryRows(`update booking_table set booking_status = 'LOST' where id = $1`, [b.bookingId]);
  if (o.exclude === "test") await queryRows(`update transaction set is_test = true where id = $1`, [b.transactionId]);
  if (o.exclude === "dealInactive") await queryRows(`update transaction set is_active = false where id = $1`, [b.transactionId]);
  if (o.exclude === "inactive") await queryRows(`update booking_table set is_active = false where id = $1`, [b.bookingId]);
  const opRows = await queryRows<{ op: string | null }>(`select main_tour_operator_id as op from booking_table where id = $1`, [b.bookingId]);
  const fact: FwFact = {
    bookingId: b.bookingId,
    clientId: client.id,
    clientName: client.name,
    owner: who,
    title: o.title,
    payDate: o.pay,
    travelDate,
    payMonth: o.pay.slice(0, 7),
    commission,
    sales: totalSales,
    operatorId: opRows[0]?.op ?? null,
    paid: false,
    // A live booking on a switched-off deal (a lost quote) still counts, so "dealInactive" is not an exclusion.
    excluded: o.exclude !== undefined && o.exclude !== "dealInactive",
  };
  s.facts.push(fact);
  return fact;
}

/**
 * Marks a booking paid in full (or not). The departures list no longer writes the "Fully paid" tick (payments are recorded on Balances),
 * so this writes the old tick row directly: the shared paid-in-full rule still honours it, which is what Forwards reads.
 */
export async function markPaid(s: Seeder, fact: FwFact, value = true): Promise<void> {
  // Leaves the org admin signed in, as the old API tick did.
  await signIn(s.page, s.w.admin.email);
  s.signedInAs = s.w.admin.id;
  await setLegacyPaid(fact.bookingId, value);
  fact.paid = value;
}

/** Company target for one calendar month (the sum of shop targets, which is what the Targets page stores). */
export async function setCompanyTarget(branchId: string, monthKey: string, amount: number): Promise<void> {
  const [y, m] = monthKey.split("-").map(Number);
  await queryRows(`insert into shop_target_table (branch_id, year, month, target_amount) values ($1, $2, $3, $4)`, [branchId, y, m, amount.toFixed(2)]);
}

/** Break-even profit for one shop and one calendar month (YYYY-MM): what the Targets page stores in shop_break_even_table. */
export async function setShopBreakEven(branchId: string, monthKey: string, amount: number): Promise<void> {
  const [y, m] = monthKey.split("-").map(Number);
  await queryRows(`insert into shop_break_even_table (branch_id, year, month, amount) values ($1, $2, $3, $4)`, [branchId, y, m, amount.toFixed(2)]);
}

/* ------------------------------- expectations ------------------------------- */

/** The facts that count, in a payment month. */
export const inMonth = (facts: FwFact[], key: string): FwFact[] => facts.filter((f) => !f.excluded && f.payMonth === key);
export const sumOf = (facts: FwFact[], pick: (f: FwFact) => number = (f) => f.commission): number => facts.reduce((s, f) => s + pick(f), 0);
export const countedIn = (facts: FwFact[], keys: string[]): FwFact[] => facts.filter((f) => !f.excluded && keys.includes(f.payMonth));
