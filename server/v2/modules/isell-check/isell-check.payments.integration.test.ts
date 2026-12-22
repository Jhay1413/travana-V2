import { beforeEach, describe, expect, it } from "vitest";
import { and, eq, isNull } from "drizzle-orm";
import { db } from "../../config/database";
import { bookingPayments } from "@shared/schema";
import { makeBooking, makeClient, makeOrg, makeTransaction, makeUser, truncateAll } from "../../test/factories";
import { integrationTokenRepository } from "../integration-token/integration-token.repository";
import { balancesRepository } from "../balances/balances.repository";
import { isellCheckRepository } from "./isell-check.repository";
import { isellCheckService } from "./isell-check.service";
import { parseIsellCheck } from "./isell-check.validator";
import { hay6765189, overview6740030, withPath } from "./isell-check.fixtures";

// DB-backed (needs the disposable test database; run with `npm run test:integration`).
// iSell is the source of truth for what was paid: storing a check tops booking_payments up to iSell's deposit figure.

let orgId: string;
let tokenId: string;
let bookingId: string;

const minutesAgo = (n: number): string => new Date(Date.now() - n * 60_000).toISOString();

function checkInput(depositPounds: number, checkedAt: string) {
  let body = withPath(hay6765189(), "payments.deposit_paid", depositPounds);
  body = withPath(body, "checked_at", checkedAt);
  const r = parseIsellCheck(body);
  if (!r.ok) throw new Error(JSON.stringify(r.errors));
  return r.data;
}

async function livePayments() {
  return db.select().from(bookingPayments).where(and(eq(bookingPayments.bookingId, bookingId), isNull(bookingPayments.deletedAt)));
}
const sumPence = (rows: { amount: string }[]): number => rows.reduce((s, r) => s + Math.round(Number(r.amount) * 100), 0);

beforeEach(async () => {
  await truncateAll();
  const org = await makeOrg();
  orgId = org.id;
  const user = await makeUser({ orgId });
  const client = await makeClient({ orgId });
  const deal = await makeTransaction({ user_id: user.id, org_id: orgId, client_id: client.id, status: "on_booking", is_test: false });
  const b = await makeBooking({ transaction_id: deal.id, hays_ref: "HAY-6765189", travel_date: "2027-05-08", booking_status: "BOOKED", is_active: true });
  bookingId = b.id;
  tokenId = (await integrationTokenRepository.insert({ orgId, kind: "isell_check", name: "Grok", tokenHash: "a".repeat(64), tokenPrefix: "ab12cd34" })).id;
});

describe("storing a check records the shortfall as ONE payment from iSell", () => {
  it("staff £500 + iSell £1,864.56 = one extra iSell payment of £1,364.56, linked to the check, no user, marked from iSell", async () => {
    await balancesRepository.insertPayment({ orgId, bookingId, amountPence: 50000, method: "cash", paidAt: "2026-11-26", note: null, userId: null, userName: "Sam" });
    const out = await isellCheckService.submit(orgId, tokenId, checkInput(1864.56, minutesAgo(10)));

    const rows = await livePayments();
    expect(rows).toHaveLength(2);
    const isell = rows.filter((r) => r.source === "isell");
    expect(isell).toHaveLength(1);
    expect(sumPence(isell)).toBe(136456);
    expect(isell[0]).toMatchObject({ isellCheckId: out.checkId, createdBy: null, createdByName: "iSell" });
    expect(sumPence(rows)).toBe(186456);
    // The Balances list shows it as from iSell.
    const listed = await balancesRepository.listPayments(orgId, bookingId);
    expect(listed.filter((p) => p.source === "isell")).toHaveLength(1);
    expect(listed.find((p) => p.source === "isell")?.isellCheckedAt).toBeInstanceOf(Date);
  });

  it("an overview check tops up to its amount_paid the same way, and stores no booking details", async () => {
    await balancesRepository.insertPayment({ orgId, bookingId, amountPence: 20000, method: "cash", paidAt: "2026-11-26", note: null, userId: null, userName: "Sam" });
    const parsed = parseIsellCheck(withPath(withPath(withPath(overview6740030(), "isell_reference", "HAY-6765189"), "checked_at", minutesAgo(10)), "payments.amount_paid", 500));
    if (!parsed.ok) throw new Error(JSON.stringify(parsed.errors));
    const out = await isellCheckService.submit(orgId, tokenId, parsed.data);
    const isell = (await livePayments()).filter((r) => r.source === "isell");
    expect(isell).toHaveLength(1);
    expect(sumPence(isell)).toBe(30000);
    expect(isell[0]).toMatchObject({ isellCheckId: out.checkId, method: "card", note: expect.stringContaining("method and date not read from iSell") });
    expect(await isellCheckRepository.latestForBooking(orgId, bookingId)).toMatchObject({ scope: "overview", snapshot: null, adults: null });
  });

  it("a replay (same checked_at) is stale and adds nothing; a newer check with the same figure adds nothing", async () => {
    const at = minutesAgo(20);
    await isellCheckService.submit(orgId, tokenId, checkInput(500, at));
    await expect(isellCheckService.submit(orgId, tokenId, checkInput(500, at))).rejects.toMatchObject({ statusCode: 409 });
    await isellCheckService.submit(orgId, tokenId, checkInput(500, minutesAgo(5)));
    expect(sumPence(await livePayments())).toBe(50000);
  });

  it("iSell later shows MORE: only the difference is added", async () => {
    await isellCheckService.submit(orgId, tokenId, checkInput(500, minutesAgo(20)));
    await isellCheckService.submit(orgId, tokenId, checkInput(1200, minutesAgo(5)));
    const rows = await livePayments();
    expect(rows).toHaveLength(2);
    expect(sumPence(rows)).toBe(120000);
  });

  it("iSell shows LESS than recorded: payments untouched, the stored check is flagged", async () => {
    await balancesRepository.insertPayment({ orgId, bookingId, amountPence: 60000, method: "card", paidAt: "2026-11-26", note: null, userId: null, userName: "Sam" });
    await isellCheckService.submit(orgId, tokenId, checkInput(500, minutesAgo(5)));
    expect(sumPence(await livePayments())).toBe(60000);
    const latest = await isellCheckRepository.latestForBooking(orgId, bookingId);
    expect(latest?.serverFlags).toContain("paid_less_than_recorded");
  });

  it("concurrent checks for one booking never record more than iSell's total", async () => {
    const checks = [30, 25, 20, 15, 10, 5].map((m) => checkInput(1864.56, minutesAgo(m)));
    const results = await Promise.allSettled(checks.map((c) => isellCheckService.submit(orgId, tokenId, c)));
    expect(results.some((r) => r.status === "fulfilled")).toBe(true);
    expect(sumPence(await livePayments())).toBe(186456);
  });

  it("a check racing a staff payment of the same booking: both are serialised on the money lock, total never exceeds iSell's figure when staff add less", async () => {
    await Promise.all([
      isellCheckService.submit(orgId, tokenId, checkInput(1000, minutesAgo(5))),
      (async () => {
        await balancesRepository.withTransaction(async () => {
          await balancesRepository.lockState(orgId, bookingId);
          await balancesRepository.insertPayment({ orgId, bookingId, amountPence: 30000, method: "cash", paidAt: "2026-12-01", note: null, userId: null, userName: "Sam" });
        });
      })(),
    ]);
    const total = sumPence(await livePayments());
    // Either order is valid: staff first (iSell adds £700) or iSell first (then staff's £300 is extra, which a later check flags).
    expect([100000, 130000]).toContain(total);
  });
});

describe("backfill from each booking's latest existing check", () => {
  it("records the latest check's payment once; a second run creates nothing", async () => {
    // A check stored before this feature existed: written straight through the repository, no payment.
    const parsed = checkInput(1864.56, minutesAgo(30));
    await isellCheckRepository.insertIfNewest({
      orgId, bookingId, haysRef: "HAY-6765189", tokenId, checkedAt: parsed.checkedAt, currency: "GBP",
      grossPackagePrice: "2780.00", grossTotalPrice: "2780.00", depositPaid: "1864.56", balanceDue: "915.44",
      paymentDueDate: "2026-12-15", departureDate: "2026-12-23", adults: 2, children: 0, infants: 0, totalPassengers: 2, passengerListCount: 2, leadCount: 1,
      emailPresent: true, emailSource: "contact_tab", grokFlags: [], serverFlags: [], snapshot: parsed.snapshot,
    });
    expect(await livePayments()).toHaveLength(0);

    const first = await isellCheckService.backfillPayments();
    expect(first).toMatchObject({ checked: 1, created: 1, createdPence: 186456 });
    const second = await isellCheckService.backfillPayments();
    expect(second).toMatchObject({ checked: 1, created: 0 });
    expect(sumPence(await livePayments())).toBe(186456);
  });
});
