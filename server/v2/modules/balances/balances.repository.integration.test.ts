// Needs a live Postgres: run with `vitest run --config vitest.integration.config.ts <path>`. Written for the throwaway test DB.
// The money rules against real rows: total (extras + upsells), paid (payments + wallet credit), the lock, scope and tenancy.
import { beforeEach, describe, expect, it, vi } from "vitest";
import { eq, sql } from "drizzle-orm";
import { db } from "../../config/database";
import { bookingBalanceState, bookingDepartureChecks, bookingPayments, booking_transfers } from "@shared/schema";
import { makeBooking, makeBookingUpsell, makeBranch, makeClient, makeOrg, makeTransaction, makeUser, truncateAll } from "../../test/factories";
import { balancesRepository } from "./balances.repository";
import { balancesService } from "./balances.service";
import { paidStateOf } from "./balances.math";

// Reminders and activity logging are not under test here and must never reach a provider.
vi.mock("./balance-reminders.service", () => ({ balanceRemindersService: { sendOne: vi.fn(), sendNewDate: vi.fn(), bulk: vi.fn() } }));
vi.mock("../activity-log/activity-log.service", () => ({ activityLogService: { recordEntity: vi.fn() } }));

const TODAY = "2026-12-17";
const NOW = new Date("2026-12-17T10:00:00Z");

let orgA: { id: string };
let orgB: { id: string };
let shopX: { id: string };
let shopY: { id: string };
let ann: { id: string };

const admin = () => ({ orgId: orgA.id, branchId: null, orgRole: "org_admin", orgRoles: ["org_admin"], userId: ann.id }) as never;
const managerOf = (branchId: string) => ({ orgId: orgA.id, branchId, orgRole: "branch_manager", orgRoles: ["branch_manager"], userId: ann.id }) as never;

async function deal(o: { orgId?: string; branchId?: string; sales?: string | null; discounts?: string; service?: string; wallet?: string; travel?: string; tick?: boolean } = {}) {
  const orgId = o.orgId ?? orgA.id;
  const client = await makeClient({ orgId });
  const txn = await makeTransaction({ user_id: ann.id, org_id: orgId, branch_id: o.branchId ?? shopX.id, client_id: client.id });
  const b = await makeBooking({
    transaction_id: txn.id,
    travel_date: o.travel ?? "2027-03-01",
    date_created: new Date("2026-11-01T10:00:00Z"),
    sales_price: o.sales === undefined ? "1000.00" : o.sales,
    ...(o.discounts ? { discounts: o.discounts } : {}),
    ...(o.service ? { service_charge: o.service } : {}),
    ...(o.wallet ? { wallet_credit: o.wallet } : {}),
  });
  if (o.tick) await db.insert(bookingDepartureChecks).values({ bookingId: b.id, orgId, fullyPaid: true });
  return b;
}

const pay = (bookingId: string, amount: string, paidAt = "2026-12-10") =>
  db.insert(bookingPayments).values({ orgId: orgA.id, bookingId, amount, method: "card", paidAt });

beforeEach(async () => {
  await truncateAll();
  orgA = await makeOrg();
  orgB = await makeOrg();
  shopX = await makeBranch(orgA.id, { name: "X" });
  shopY = await makeBranch(orgA.id, { name: "Y" });
  ann = await makeUser();
});

describe("total and paid", () => {
  it("total = sales - discounts + service charge + extras not in the package + active upsells, in exact pence", async () => {
    const b = await deal({ sales: "2000.10", discounts: "100.05", service: "25.00" });
    await db.insert(booking_transfers).values({ booking_id: b.id, cost: "150.20", is_included_in_package: false });
    await db.insert(booking_transfers).values({ booking_id: b.id, cost: "999.00", is_included_in_package: true });
    await makeBookingUpsell({ booking_id: b.id, sales_price: "40.00", is_active: true });
    await makeBookingUpsell({ booking_id: b.id, sales_price: "500.00", is_active: false });
    const row = await balancesRepository.findCore(orgA.id, b.id, TODAY);
    expect(row?.totalPence).toBe(211525);
  });

  it("paid = live payments + wallet credit; a soft-deleted payment is ignored", async () => {
    const b = await deal({ wallet: "20.00" });
    await pay(b.id, "100.50");
    await db.insert(bookingPayments).values({ orgId: orgA.id, bookingId: b.id, amount: "300.00", method: "cash", paidAt: "2026-12-10", deletedAt: new Date() });
    const row = await balancesRepository.findCore(orgA.id, b.id, TODAY);
    expect(row).toMatchObject({ paidPence: 12050, walletPence: 2000 });
  });

  it("the due date is the operator-weeks date until a moved date overrides it", async () => {
    const b = await deal({ travel: "2027-03-01" });
    expect(await balancesRepository.findCore(orgA.id, b.id, TODAY)).toMatchObject({ defaultDue: "2026-11-23", effectiveDue: "2026-11-23", overrideDue: null, daysToDue: -24 });
    await db.insert(bookingBalanceState).values({ bookingId: b.id, orgId: orgA.id, dueDateOverride: "2026-12-30" });
    expect(await balancesRepository.findCore(orgA.id, b.id, TODAY)).toMatchObject({ effectiveDue: "2026-12-30", overrideDue: "2026-12-30", daysToDue: 13 });
  });
});

describe("the SQL paid rule equals the TypeScript rule over a matrix", () => {
  it("agrees on tick-only, payments-only, part-paid, overpaid, no-total and an undone tick", async () => {
    const cases = [
      { name: "tick-only", sales: "500.00", tick: true, paid: null },
      { name: "payments-only", sales: "500.00", tick: false, paid: "500.00" },
      { name: "part-paid", sales: "500.00", tick: false, paid: "499.99" },
      { name: "overpaid", sales: "500.00", tick: false, paid: "650.00" },
      { name: "no-total", sales: null, tick: false, paid: null },
      { name: "wallet-pays", sales: "500.00", tick: false, paid: null, wallet: "500.00" },
      { name: "undone-tick", sales: "500.00", tick: true, paid: null, undone: true },
    ];
    for (const c of cases) {
      const b = await deal({ sales: c.sales, tick: c.tick, ...(c.wallet ? { wallet: c.wallet } : {}) });
      if (c.paid) await pay(b.id, c.paid);
      if (c.undone) await db.insert(bookingBalanceState).values({ bookingId: b.id, orgId: orgA.id, legacyPaidClearedAt: new Date() });
      const row = await balancesRepository.findCore(orgA.id, b.id, TODAY);
      const ts = paidStateOf({ totalPence: row?.totalPence ?? 0, paidPence: row?.paidPence ?? 0, legacyTick: row?.legacyTick ?? false });
      const page = await balancesRepository.listPage({ orgId: orgA.id, branchId: null }, TODAY, { filter: "paid", agentId: null, q: null, page: 1, pageSize: 100 });
      expect(page.rows.some((r) => r.bookingId === b.id), `${c.name}: SQL paid filter vs TS`).toBe(ts.paidInFull);
      const rawPaid = await db.execute(sql`select 1 from ${bookingDepartureChecks} where ${bookingDepartureChecks.bookingId} = ${b.id} and ${bookingDepartureChecks.fullyPaid}`);
      expect(rawPaid.rows.length > 0).toBe(c.tick);
    }
  });
});

describe("scope and tenancy", () => {
  it("another organisation's booking is 404 for every read and write", async () => {
    const other = await deal({ orgId: orgB.id, branchId: (await makeBranch(orgB.id)).id });
    await expect(balancesService.detail(admin(), other.id, NOW)).rejects.toMatchObject({ statusCode: 404 });
    await expect(balancesService.recordPayment(admin(), other.id, { amountPence: 100, method: "card", paidAt: "2026-12-10" }, NOW)).rejects.toMatchObject({ statusCode: 404 });
    await expect(balancesService.deletePayment(admin(), other.id, "00000000-0000-4000-8000-000000000000", NOW)).rejects.toMatchObject({ statusCode: 404 });
  });

  it("a manager in another shop gets 403, and sees only their own shop in the list", async () => {
    const mine = await deal({ branchId: shopX.id });
    const theirs = await deal({ branchId: shopY.id });
    await expect(balancesService.recordPayment(managerOf(shopX.id), theirs.id, { amountPence: 100, method: "card", paidAt: "2026-12-10" }, NOW)).rejects.toMatchObject({ statusCode: 403 });
    const list = await balancesService.list(managerOf(shopX.id), {}, NOW);
    expect(list.rows.map((r) => r.bookingId)).toEqual([mine.id]);
  });

  it("a payment id of another booking is 404 and nothing changes", async () => {
    const a = await deal();
    const b = await deal();
    const [p] = await pay(b.id, "100.00").returning();
    await expect(balancesService.deletePayment(admin(), a.id, (p as { id: string }).id, NOW)).rejects.toMatchObject({ statusCode: 404 });
    expect((await balancesRepository.findCore(orgA.id, b.id, TODAY))?.paidPence).toBe(10000);
  });
});

describe("payments write under the booking's lock", () => {
  it("two payments at the same moment cannot take the booking past its total", async () => {
    const b = await deal({ sales: "1000.00" });
    const attempt = () => balancesService.recordPayment(admin(), b.id, { amountPence: 60000, method: "card", paidAt: "2026-12-10" }, NOW);
    const results = await Promise.allSettled([attempt(), attempt()]);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect(results.filter((r) => r.status === "rejected")).toHaveLength(1);
    const [row] = await db.select({ n: sql<number>`count(*)::int` }).from(bookingPayments).where(eq(bookingPayments.bookingId, b.id));
    expect(row?.n).toBe(1);
    expect((await balancesRepository.findCore(orgA.id, b.id, TODAY))?.paidPence).toBe(60000);
  });

  it("records, edits and soft-deletes; the money follows and the deleted row is kept", async () => {
    const b = await deal({ sales: "1000.00" });
    const after = await balancesService.recordPayment(admin(), b.id, { amountPence: 40000, method: "bank_transfer", paidAt: "2026-12-10" }, NOW);
    expect(after).toMatchObject({ paidPence: 40000, stillToPayPence: 60000, pctPaid: 40, status: "overdue" });
    const id = after.payments[0]?.id as string;
    const edited = await balancesService.editPayment(admin(), b.id, id, { amountPence: 100000 }, NOW);
    expect(edited).toMatchObject({ status: "paid", paidVia: "payments", stillToPayPence: 0 });
    const deleted = await balancesService.deletePayment(admin(), b.id, id, NOW);
    expect(deleted).toMatchObject({ paidPence: 0, stillToPayPence: 100000 });
    const kept = await db.select().from(bookingPayments).where(eq(bookingPayments.bookingId, b.id));
    expect(kept).toHaveLength(1);
    expect(kept[0]?.deletedAt).not.toBeNull();
  });

  it("undoing an old paid mark is admin-only and turns the booking back into owing", async () => {
    const b = await deal({ sales: "1000.00", tick: true });
    await expect(balancesService.undoLegacyPaid(managerOf(shopX.id), b.id, NOW)).rejects.toMatchObject({ statusCode: 403 });
    const d = await balancesService.undoLegacyPaid(admin(), b.id, NOW);
    expect(d).toMatchObject({ status: "overdue", stillToPayPence: 100000, legacyTick: null });
  });
});

describe("the list filters", () => {
  it("'all' is owing plus 'No price set': paid bookings sit under 'paid' only, and the chip adds owingCount + noTotalCount", async () => {
    const owing = await deal({ sales: "500.00" });
    const noPrice = await deal({ sales: null });
    const paid = await deal({ sales: "500.00" });
    await pay(paid.id, "500.00");
    const all = await balancesService.list(admin(), { filter: "all" }, NOW);
    expect(all.rows.map((r) => r.bookingId).sort()).toEqual([owing.id, noPrice.id].sort());
    const s = await balancesService.summary(admin(), {}, NOW);
    expect(all.total).toBe(s.owingCount + s.noTotalCount);
    // The one owing booking is overdue (due 2026-11-23), so one reminder is eligible; the cap is exposed for the client's "first 200".
    expect(s).toMatchObject({ bulkEligibleCount: 1, bulkCap: 200, bulkWillSendCount: 1 });
    expect((await balancesService.list(admin(), { filter: "paid" }, NOW)).rows.map((r) => r.bookingId)).toEqual([paid.id]);
  });
});

describe("Balances due and the due date filter", () => {
  // TODAY is 2026-12-17 and the due date is 98 days before travel.
  it("'due' holds overdue and up to 31 days ahead, not later ones or unpriced ones", async () => {
    const overdue = await deal({ travel: "2027-03-01" });
    const edge = await deal({ travel: "2027-04-25" });
    await deal({ travel: "2027-04-26" });
    await deal({ sales: null });
    const page = await balancesService.list(admin(), {}, NOW);
    expect(page.rows.map((r) => r.bookingId)).toEqual([overdue.id, edge.id]);
    expect(page.total).toBe(2);
  });

  it("filters on the due date in force, inclusive, with a matching count", async () => {
    const early = await deal({ travel: "2027-06-07" }); // due 2027-03-01
    const moved = await deal({ travel: "2027-09-01" });
    await db.insert(bookingBalanceState).values({ bookingId: moved.id, orgId: orgA.id, dueDateOverride: "2027-03-31" });
    await deal({ travel: "2027-07-08" }); // due 2027-04-01
    const march = await balancesService.list(admin(), { filter: "all", dueFrom: "2027-03-01", dueTo: "2027-03-31", pageSize: "1" }, NOW);
    expect(march.total).toBe(2);
    expect(march.rows.map((r) => r.bookingId)).toEqual([early.id]);
    const upTo = await balancesService.list(admin(), { filter: "all", dueTo: "2027-03-01" }, NOW);
    expect(upTo.rows.map((r) => r.bookingId)).toEqual([early.id]);
  });
});

describe("reminder reservations (the unique index is the final guard)", () => {
  beforeEach(async () => {
    // A throwaway DB created before the index covered 'pending' keeps the old predicate (drizzle-kit push does not rewrite
    // an existing partial index): bring it in line with shared/schema.ts so the test checks the real rule.
    const def = await db.execute(sql`select indexdef from pg_indexes where indexname = 'uq_booking_balance_reminders_stage_sent'`);
    if (!String((def.rows[0] as { indexdef?: string } | undefined)?.indexdef ?? "").includes("pending")) {
      await db.execute(sql`drop index if exists uq_booking_balance_reminders_stage_sent`);
      await db.execute(sql`create unique index uq_booking_balance_reminders_stage_sent on booking_balance_reminders (booking_id, cycle, stage) where status in ('sent', 'fallback', 'pending')`);
    }
  });

  it("a stage can be reserved once; not sent frees it; sent keeps it held", async () => {
    const { balanceRemindersRepository: reminders } = await import("./balance-reminders.repository");
    const b = await deal();
    const client = await makeClient({ orgId: orgA.id });
    const base = { orgId: orgA.id, bookingId: b.id, clientId: client.id, stage: 1 as const, cycle: 0, batchId: null, amountPence: 100000, dueDate: "2026-11-23", userId: ann.id, userName: "Ann" };
    const first = await reminders.reserve(base);
    expect(first).not.toBeNull();
    expect(await reminders.reserve(base)).toBeNull();
    expect(await reminders.countHeldInCycle(orgA.id, b.id, 0)).toBe(1);
    await reminders.settle(orgA.id, first as string, { channel: "whatsapp", status: "not_sent", reason: "opted_out" });
    expect(await reminders.countHeldInCycle(orgA.id, b.id, 0)).toBe(0);
    const second = await reminders.reserve(base);
    expect(second).not.toBeNull();
    await reminders.settle(orgA.id, second as string, { channel: "wa_link", status: "fallback", reason: null });
    expect(await reminders.reserve(base)).toBeNull();
    expect(await reminders.countHeldInCycle(orgA.id, b.id, 0)).toBe(1);
    // A new cycle ("start again from the 1st") is a clean slate.
    expect(await reminders.reserve({ ...base, cycle: 1 })).not.toBeNull();
  });

  it("an abandoned pending reservation is released after the cut-off", async () => {
    const { balanceRemindersRepository: reminders } = await import("./balance-reminders.repository");
    const b = await deal();
    const client = await makeClient({ orgId: orgA.id });
    const base = { orgId: orgA.id, bookingId: b.id, clientId: client.id, stage: 2 as const, cycle: 0, batchId: null, amountPence: 1, dueDate: "2026-11-23", userId: ann.id, userName: "Ann" };
    await reminders.reserve(base);
    await reminders.releaseAbandoned(orgA.id, b.id, new Date(Date.now() - 60_000));
    expect(await reminders.countHeldInCycle(orgA.id, b.id, 0)).toBe(1);
    await reminders.releaseAbandoned(orgA.id, b.id, new Date(Date.now() + 60_000));
    expect(await reminders.countHeldInCycle(orgA.id, b.id, 0)).toBe(0);
  });
});

describe("Collected this month and the list scope", () => {
  it("counts by payment date in the London month, and includes bookings that have already travelled", async () => {
    const live = await deal({ travel: "2027-03-01" });
    const travelled = await deal({ travel: "2026-12-01" });
    await pay(live.id, "100.00", "2026-12-01");
    await pay(live.id, "50.00", "2026-11-30");
    await pay(travelled.id, "25.00", "2026-12-16");
    expect(await balancesRepository.collectedBetween({ orgId: orgA.id, branchId: null }, "2026-12-01", "2027-01-01")).toBe(12500);
  });

  it("the list holds upcoming live bookings only and counts owing, overdue and paid separately", async () => {
    const owing = await deal({ travel: "2027-03-01" });
    await deal({ travel: "2026-12-10" });
    const paid = await deal({ travel: "2027-04-01" });
    await pay(paid.id, "1000.00");
    const s = await balancesService.summary(admin(), {}, NOW);
    expect(s).toMatchObject({ owingCount: 1, overdueCount: 1, paidInFullCount: 1, totalOwingPence: 100000, overduePence: 100000 });
    const list = await balancesService.list(admin(), { filter: "overdue" }, NOW);
    expect(list.rows.map((r) => r.bookingId)).toEqual([owing.id]);
  });
});
