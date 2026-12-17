/**
 * Helpers for the Balances specs (/agency/balances and /api/v2/balances).
 *
 * Money is integer pence in the API. Dates are London days. A booking made by seedBooking has a sales price of GBP 2,400
 * (240000 pence) unless the spec sets another, and the default operator weeks are 14, so its balance is due 98 days before travel.
 * That makes the bucket of a booking easy to pick from its travel date (T = today, London):
 *   travel T+10   -> due T-88  overdue   (and "travel within 2 weeks")
 *   travel T+60   -> due T-38  overdue
 *   travel T+101  -> due T+3   due this week
 *   travel T+118  -> due T+20  due within a month
 *   travel T+158  -> due T+60  due later
 * Nothing here sends anything. The reminder sends of a single booking come back as a wa.me hand-over while the agency has no
 * WhatsApp connection (nothing leaves the test server); the specs that connect the fake SendSeven say so and run in the serial lane.
 */
import type { APIRequestContext, APIResponse, Page } from "@playwright/test";
import { ukAddDays, ukDateString } from "../../server/v2/utils/london-dates";
import { apiCreateClient, dataOf, signIn } from "./deals";
import { expect } from "./fixtures";
import { queryRows } from "./seed";
import { seedBooking, type Person, type WorkWorld } from "./work";

export const BAL = "/api/v2/balances";

export const londonToday = (): string => ukDateString(new Date());
export const addDays = (ymd: string, n: number): string => ukDateString(ukAddDays(new Date(`${ymd}T12:00:00Z`), n));
export const inDays = (n: number): string => addDays(londonToday(), n);

/** Travel dates that put a default (14 week) booking in each bucket. */
export const TRAVEL = { overdueSoon: 10, overdue: 60, week: 101, month: 118, later: 158 } as const;

export interface Payment {
  id: string;
  amountPence: number;
  method: string;
  paidAt: string;
  note: string | null;
  label: string;
  createdByName: string | null;
  editable?: boolean;
}

export interface Reminders {
  cycle: number;
  sent: { stage: number; at: string; byName: string | null; channel: string }[];
  nextStage: 1 | 2 | 3 | null;
}

export interface BalanceRow {
  bookingId: string;
  clientId: string;
  clientName: string;
  destination: string | null;
  haysRef: string;
  agent: { id: string; name: string } | null;
  travelDate: string;
  daysToTravel: number;
  dueDate: string;
  defaultDueDate: string;
  movedFrom: string | null;
  daysToDue: number;
  totalPence: number;
  paidPence: number;
  stillToPayPence: number;
  pctPaid: number;
  status: "overdue" | "week" | "month" | "later" | "paid" | "no_total";
  paidVia: "payments" | "tick" | null;
  lastPayment: { paidAt: string; method: string } | null;
  reminders: Reminders;
}

export interface BalanceDetail extends BalanceRow {
  payments: Payment[];
  dueChanges: { from: string; to: string; reason: string | null; restarted: boolean; clientTold: boolean; byName: string | null; at: string }[];
  latestAllowedDue: string;
  canMoveDue: boolean;
  legacyTick: { byName: string | null; at: string } | null;
}

export interface Summary {
  today: string;
  monthLabel: string;
  totalOwingPence: number;
  owingCount: number;
  overduePence: number;
  overdueCount: number;
  collectedThisMonthPence: number;
  buckets: {
    overdue: { pence: number; count: number; travelWithin14: number };
    week: { pence: number; count: number };
    month: { pence: number; count: number };
    later: { pence: number; count: number };
  };
  paidInFullCount: number;
  noTotalCount: number;
  bulkEligibleCount: number;
  bulkCap: number;
  bulkWillSendCount: number;
  agents: { id: string; name: string }[];
}

export interface SeededBalance {
  bookingId: string;
  clientId: string;
  clientName: string;
}

/** A live booking for a new client, made by `who` (the page is left signed in as them). Travels `days` from today. */
export async function seedBalanceBooking(
  page: Page,
  w: WorkWorld,
  who: Person,
  opts: { days: number; salesPrice?: number; title?: string; createdDaysAgo?: number },
): Promise<SeededBalance> {
  await signIn(page, who.email);
  const client = await apiCreateClient(page.request);
  const bw = { agency: w.agency, userId: who.id, clientId: client.id, clientSurname: client.surename };
  const created = new Date(Date.now() - (opts.createdDaysAgo ?? 0) * 86_400_000);
  const b = await seedBooking(page.request, bw, {
    title: opts.title ?? `Balance ${client.surename}`,
    packageCommission: 100,
    salesPrice: opts.salesPrice,
    createdAt: created,
    clientId: client.id,
    travelDate: inDays(opts.days),
  });
  return { bookingId: b.bookingId, clientId: client.id, clientName: `${client.firstName} ${client.surename}` };
}

/** Gives a booking no price at all (the "No price set" status). Straight row update. */
export async function clearPrice(bookingId: string): Promise<void> {
  await queryRows(`update booking_table set sales_price = 0, discounts = 0, service_charge = 0 where id = $1`, [bookingId]);
}

/** The old "Fully paid" tick, written straight to its row (the screens no longer write it). */
export async function setLegacyPaid(bookingId: string, value = true): Promise<void> {
  await queryRows(
    `insert into booking_departure_checks (booking_id, org_id, fully_paid)
       select b.id, t.org_id, $2 from booking_table b join transaction t on t.id = b.transaction_id where b.id = $1
     on conflict (booking_id) do update set fully_paid = $2`,
    [bookingId, value],
  );
}

/** Records a payment straight in the table (for specs whose subject is not recording). `pence` is the amount. */
export async function insertPayment(bookingId: string, pence: number, opts: { method?: "card" | "bank_transfer" | "cash"; paidAt?: string } = {}): Promise<string> {
  const [row] = await queryRows<{ id: string }>(
    `insert into booking_payments (org_id, booking_id, amount, method, paid_at, created_by_name)
       select t.org_id, b.id, $2::numeric / 100, $3::booking_payment_method, $4::date, 'E2E'
         from booking_table b join transaction t on t.id = b.transaction_id where b.id = $1
     returning id`,
    [bookingId, pence, opts.method ?? "card", opts.paidAt ?? londonToday()],
  );
  return row.id;
}

/** Marks a booking paid in full the way the app now does it: payments that add up to the total. */
export async function payInFull(bookingId: string): Promise<void> {
  const [row] = await queryRows<{ total: string }>(
    `select round((coalesce(sales_price,0) - coalesce(discounts,0) + coalesce(service_charge,0)) * 100)::text as total from booking_table where id = $1`,
    [bookingId],
  );
  await insertPayment(bookingId, Number(row.total));
}

export async function summary(request: APIRequestContext, qs = ""): Promise<Summary> {
  return dataOf<Summary>(await request.get(`${BAL}/summary${qs ? `?${qs}` : ""}`));
}

export async function list(request: APIRequestContext, qs = ""): Promise<{ rows: BalanceRow[]; total: number; page: number; pageSize: number }> {
  return dataOf(await request.get(`${BAL}${qs ? `?${qs}` : ""}`));
}

export async function detail(request: APIRequestContext, bookingId: string): Promise<BalanceDetail> {
  return dataOf<BalanceDetail>(await request.get(`${BAL}/${bookingId}`));
}

export const recordPayment = (request: APIRequestContext, bookingId: string, body: Record<string, unknown>): Promise<APIResponse> =>
  request.post(`${BAL}/${bookingId}/payments`, { data: { method: "card", paidAt: londonToday(), ...body } });

export const moveDue = (request: APIRequestContext, bookingId: string, body: Record<string, unknown>): Promise<APIResponse> =>
  request.put(`${BAL}/${bookingId}/due-date`, { data: { restartReminders: false, tellClient: false, ...body } });

export const sendReminder = (request: APIRequestContext, bookingId: string, stage: number, channel?: string): Promise<APIResponse> =>
  request.post(`${BAL}/${bookingId}/reminders`, { data: { stage, ...(channel ? { channel } : {}) } });

export async function messageOf(res: APIResponse): Promise<string> {
  const text = await res.text();
  try {
    const body = JSON.parse(text) as { message?: string; error?: string };
    return body.message ?? body.error ?? text;
  } catch {
    return text;
  }
}

export async function expectRefused(res: APIResponse, status: number, message?: string | RegExp): Promise<void> {
  expect(res.status(), await res.text()).toBe(status);
  if (message !== undefined) {
    const text = await messageOf(res);
    if (typeof message === "string") expect(text).toContain(message);
    else expect(text).toMatch(message);
  }
}

export const pounds = (pence: number): string => {
  const whole = Math.floor(pence / 100);
  const rest = pence % 100;
  return `£${whole.toLocaleString("en-GB")}${rest ? `.${String(rest).padStart(2, "0")}` : ""}`;
};

/** Rows on screen, as booking ids, in page order. */
export const balanceRowIds = (page: Page): Promise<string[]> =>
  page.locator('[data-testid^="row-balance-"]').evaluateAll((els) => els.map((e) => (e.getAttribute("data-testid") ?? "").replace("row-balance-", "")));

export async function openBalances(page: Page, qs = ""): Promise<void> {
  await page.goto(`/agency/balances${qs ? `?${qs}` : ""}`);
  await expect(page.getByTestId("balances-page")).toBeVisible({ timeout: 90_000 });
}
