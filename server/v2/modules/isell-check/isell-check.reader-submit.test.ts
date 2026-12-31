import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  checks: { findLiveByHaysRef: vi.fn(), findLiveInOrg: vi.fn(), insertIfNewest: vi.fn(), inTransaction: vi.fn(), cacheIsellBookingId: vi.fn() },
  balancesRepo: {
    lockState: vi.fn(),
    findCore: vi.fn(),
    listPaymentsWithDeleted: vi.fn(),
    findReceiptIdsOnOtherBookings: vi.fn(),
    insertReceiptPayment: vi.fn(),
    linkPaymentToReceipt: vi.fn(),
    replaceLumpPayment: vi.fn(),
    listBookingsWithLumpPayments: vi.fn(),
  },
  requests: { findOpenByRef: vi.fn(), findJobById: vi.fn(), fulfilOpenForBooking: vi.fn(), upsertManual: vi.fn() },
  settings: { resolve: vi.fn() },
  record: vi.fn(),
}));
vi.mock("../isell-settings/isell-settings.service", () => ({ isellSettingsService: mocks.settings }));
vi.mock("./isell-check.repository", () => ({ isellCheckRepository: mocks.checks }));
vi.mock("./isell-check-request.repository", () => ({ isellCheckRequestRepository: mocks.requests }));
vi.mock("../balances/balances.service", () => ({ balancesService: {} }));
vi.mock("../balances/balances.repository", () => ({ balancesRepository: mocks.balancesRepo }));
vi.mock("../activity-log/activity-log.service", () => ({ activityLogService: { record: mocks.record } }));
vi.mock("../booking/booking-access", () => ({ assertBookingReadable: vi.fn(), assertBookingWritable: vi.fn() }));

import type { IsellBookingRead } from "@shared/isell-check/isell-reader.contract";
import { isellCheckService } from "./isell-check.service";

const NOW = new Date("2026-12-21T10:00:00Z");
const booking = { bookingId: "b1", haysRef: "HAY-6435106", partySize: 2 };
const read = (over: Partial<IsellBookingRead> = {}): IsellBookingRead => ({
  haysRef: "HAY-6435106",
  isellBookingId: "90666205",
  bookedOn: "2026-07-13",
  departureDate: "2027-08-25",
  bookingStatus: "Changed",
  dueDate: "2027-07-14",
  balanceDuePence: 144711,
  tradingName: "Tinas Travel Deals",
  receipts: [
    { id: "17382569", date: "2026-07-13", method: "Visa Debit", totalPence: 18000, cardFeePence: 0, unapportionedPence: 0 },
    { id: "17645193", date: "2026-08-20", method: "Direct Debit Subscription", totalPence: 20670, cardFeePence: 0, unapportionedPence: 0 },
  ],
  refunds: [],
  ...over,
});
const fact = (over: Record<string, unknown> = {}) => ({ id: "p", amountPence: 18000, paidAt: "2026-07-13", source: "staff", isellReceiptId: null, deleted: false, edited: false, createdAt: new Date("2026-07-13T10:00:00Z"), ...over });

beforeEach(() => {
  vi.resetAllMocks();
  mocks.checks.findLiveByHaysRef.mockResolvedValue([booking]);
  mocks.checks.findLiveInOrg.mockResolvedValue([booking]);
  mocks.checks.insertIfNewest.mockResolvedValue({ id: "c1", first: true });
  mocks.checks.inTransaction.mockImplementation(async (fn: () => Promise<unknown>) => fn());
  mocks.requests.findOpenByRef.mockResolvedValue([]);
  mocks.requests.findJobById.mockResolvedValue(null);
  mocks.requests.fulfilOpenForBooking.mockResolvedValue([]);
  mocks.balancesRepo.lockState.mockResolvedValue({ reminderCycle: 0, dueDateOverride: null });
  mocks.balancesRepo.findCore.mockResolvedValue({ paidPence: 0, isLive: true });
  mocks.balancesRepo.listPaymentsWithDeleted.mockResolvedValue([]);
  mocks.balancesRepo.findReceiptIdsOnOtherBookings.mockResolvedValue(new Set());
  mocks.balancesRepo.insertReceiptPayment.mockResolvedValue("new-pay");
  mocks.balancesRepo.linkPaymentToReceipt.mockResolvedValue(true);
  mocks.balancesRepo.replaceLumpPayment.mockResolvedValue(true);
});

describe("submitFromReader: the check", () => {
  it("stores iSell's Total Cost and Profit (which may be negative), or nulls when the Overview was not read", async () => {
    await isellCheckService.submitFromReader("org-1", null, read({ totalCostPence: 240000, profitPence: -1250 }), NOW);
    expect(mocks.checks.insertIfNewest).toHaveBeenLastCalledWith(expect.objectContaining({ isellTotalCost: "2400.00", isellProfit: "-12.50" }));
    await isellCheckService.submitFromReader("org-1", null, read(), NOW);
    expect(mocks.checks.insertIfNewest).toHaveBeenLastCalledWith(expect.objectContaining({ isellTotalCost: null, isellProfit: null }));
    expect(mocks.balancesRepo.insertReceiptPayment).toHaveBeenCalled();
  });

  it("stores a receipts check from the reader with iSell\u2019s figures, under the booking\u2019s money lock, and caches the iSell id", async () => {
    const out = await isellCheckService.submitFromReader("org-1", null, read(), NOW);
    expect(out).toMatchObject({ kind: "stored", created: 2, linked: 0, replaced: 0, result: { status: "created", checkId: "c1", bookingId: "b1" } });
    expect(mocks.balancesRepo.lockState).toHaveBeenCalledWith("org-1", "b1");
    expect(mocks.checks.insertIfNewest).toHaveBeenCalledWith(
      expect.objectContaining({
        orgId: "org-1",
        bookingId: "b1",
        tokenId: null,
        scope: "receipts",
        source: "reader",
        isellBookingId: "90666205",
        depositPaid: "386.70",
        balanceDue: "1447.11",
        grossTotalPrice: "1833.81",
        paymentDueDate: "2027-07-14",
        departureDate: "2027-08-25",
        depositDate: "2026-08-20",
        grokFlags: [],
      }),
    );
    expect(mocks.checks.cacheIsellBookingId).toHaveBeenCalledWith("b1", "90666205");
    expect(mocks.requests.fulfilOpenForBooking).toHaveBeenCalledWith("b1", "c1", "2026-12-21");
  });

  it("a booking with no iSell due date stores NO due date and is flagged, never an invented one", async () => {
    await isellCheckService.submitFromReader("org-1", null, read({ dueDate: null }), NOW);
    const stored = mocks.checks.insertIfNewest.mock.calls[0][0];
    expect(stored.paymentDueDate).toBeNull();
    expect(stored.serverFlags).toContain("isell_due_date_missing");
  });

  it("a stale check writes nothing", async () => {
    mocks.checks.insertIfNewest.mockResolvedValue(null);
    expect(await isellCheckService.submitFromReader("org-1", null, read(), NOW)).toEqual({ kind: "stale" });
    expect(mocks.balancesRepo.insertReceiptPayment).not.toHaveBeenCalled();
    expect(mocks.checks.cacheIsellBookingId).not.toHaveBeenCalled();
  });

  it("no live booking with the ref, or several, is unmatched / ambiguous", async () => {
    mocks.checks.findLiveByHaysRef.mockResolvedValue([]);
    expect(await isellCheckService.submitFromReader("org-1", null, read(), NOW)).toEqual({ kind: "unmatched" });
    mocks.checks.findLiveByHaysRef.mockResolvedValue([booking, { ...booking, bookingId: "b2" }]);
    expect(await isellCheckService.submitFromReader("org-1", null, read(), NOW)).toEqual({ kind: "ambiguous" });
    expect(mocks.checks.insertIfNewest).not.toHaveBeenCalled();
  });

  it("a request of another agency or another ref never pins the booking", async () => {
    mocks.requests.findJobById.mockResolvedValue({ id: "r1", orgId: "org-2", bookingId: "other", haysRef: "HAY-6435106" });
    await isellCheckService.submitFromReader("org-1", "r1", read(), NOW);
    expect(mocks.checks.findLiveInOrg).not.toHaveBeenCalledWith("org-1", ["other"]);
  });

  it("the request pins its own booking when it matches", async () => {
    mocks.requests.findJobById.mockResolvedValue({ id: "r1", orgId: "org-1", bookingId: "b1", haysRef: "HAY-6435106" });
    const out = await isellCheckService.submitFromReader("org-1", "r1", read(), NOW);
    expect(out.kind).toBe("stored");
    expect(mocks.checks.findLiveInOrg).toHaveBeenCalledWith("org-1", ["b1"]);
  });

  it("a request whose booking is no longer live is unmatched", async () => {
    mocks.requests.findJobById.mockResolvedValue({ id: "r1", orgId: "org-1", bookingId: "b1", haysRef: "HAY-6435106" });
    mocks.checks.findLiveInOrg.mockResolvedValue([]);
    expect(await isellCheckService.submitFromReader("org-1", "r1", read(), NOW)).toEqual({ kind: "unmatched" });
  });

  it("flags a due date after departure", async () => {
    await isellCheckService.submitFromReader("org-1", null, read({ dueDate: "2027-09-01" }), NOW);
    expect(mocks.checks.insertIfNewest.mock.calls[0][0].serverFlags).toContain("due_after_departure");
  });
});

describe("submitFromReader: the payments", () => {
  it("writes one payment per receipt, by iSell, linked to the check and the receipt, with one amount-only log entry each", async () => {
    await isellCheckService.submitFromReader("org-1", null, read(), NOW);
    expect(mocks.balancesRepo.insertReceiptPayment).toHaveBeenCalledTimes(2);
    expect(mocks.balancesRepo.insertReceiptPayment).toHaveBeenNthCalledWith(1, {
      orgId: "org-1",
      bookingId: "b1",
      amountPence: 18000,
      method: "card",
      paidAt: "2026-07-13",
      note: "iSell receipt #17382569",
      userId: null,
      userName: "iSell",
      source: "isell",
      isellCheckId: "c1",
      isellReceiptId: "17382569",
    });
    expect(mocks.record).toHaveBeenCalledTimes(2);
    expect(mocks.record.mock.calls[0][1]).toMatchObject({ action: "isell.payment.recorded", metadata: { amountPence: 18000 } });
    expect(JSON.stringify(mocks.record.mock.calls)).not.toContain("17382569");
  });

  it("links a matching staff payment instead of adding a row", async () => {
    mocks.balancesRepo.listPaymentsWithDeleted.mockResolvedValue([fact({ id: "staff-1", paidAt: "2026-07-14" })]);
    mocks.balancesRepo.findCore.mockResolvedValue({ paidPence: 18000, isLive: true });
    const out = await isellCheckService.submitFromReader("org-1", null, read(), NOW);
    expect(mocks.balancesRepo.linkPaymentToReceipt).toHaveBeenCalledWith("org-1", "b1", "staff-1", "17382569");
    expect(out).toMatchObject({ created: 1, linked: 1 });
    expect(mocks.record.mock.calls.map((c) => c[1].action).sort()).toEqual(["isell.payment.linked", "isell.payment.recorded"]);
  });

  it("replaces an old lump top-up in the same run, with the reason in its note", async () => {
    mocks.balancesRepo.listPaymentsWithDeleted.mockResolvedValue([fact({ id: "lump", source: "isell", amountPence: 38670, paidAt: "2026-08-20" })]);
    mocks.balancesRepo.findCore.mockResolvedValue({ paidPence: 38670, isLive: true });
    const out = await isellCheckService.submitFromReader("org-1", null, read(), NOW);
    expect(mocks.balancesRepo.replaceLumpPayment).toHaveBeenCalledWith("org-1", "b1", "lump", "Replaced by iSell receipts on 21 Dec 2026");
    expect(out).toMatchObject({ created: 2, replaced: 1 });
    expect(mocks.record.mock.calls.map((c) => c[1].action)).toContain("isell.payment.replaced");
  });

  it("is idempotent: receipts that already have a payment add nothing and write no log", async () => {
    mocks.balancesRepo.listPaymentsWithDeleted.mockResolvedValue([
      fact({ id: "a", source: "isell", isellReceiptId: "17382569" }),
      fact({ id: "b", source: "isell", isellReceiptId: "17645193", amountPence: 20670, paidAt: "2026-08-20" }),
    ]);
    mocks.balancesRepo.findCore.mockResolvedValue({ paidPence: 38670, isLive: true });
    const out = await isellCheckService.submitFromReader("org-1", null, read(), NOW);
    expect(out).toMatchObject({ kind: "stored", created: 0, linked: 0, replaced: 0 });
    expect(mocks.balancesRepo.insertReceiptPayment).not.toHaveBeenCalled();
    expect(mocks.record).not.toHaveBeenCalled();
  });

  it("never re-adds a receipt staff deleted: flagged on the check", async () => {
    mocks.balancesRepo.listPaymentsWithDeleted.mockResolvedValue([fact({ id: "a", source: "isell", isellReceiptId: "17382569", deleted: true })]);
    await isellCheckService.submitFromReader("org-1", null, read({ receipts: read().receipts.slice(0, 1) }), NOW);
    expect(mocks.balancesRepo.insertReceiptPayment).not.toHaveBeenCalled();
    expect(mocks.checks.insertIfNewest.mock.calls[0][0].serverFlags).toContain("isell_receipt_removed_in_travana");
  });

  it("a receipt already recorded on another booking is left out of the plan (before room), skipped and flagged", async () => {
    mocks.balancesRepo.findReceiptIdsOnOtherBookings.mockResolvedValue(new Set(["17382569"]));
    const out = await isellCheckService.submitFromReader("org-1", null, read(), NOW);
    expect(out).toMatchObject({ created: 1 });
    expect(mocks.balancesRepo.insertReceiptPayment).toHaveBeenCalledTimes(1);
    expect(mocks.balancesRepo.insertReceiptPayment.mock.calls[0][0].isellReceiptId).toBe("17645193");
    expect(mocks.checks.insertIfNewest.mock.calls[0][0].serverFlags).toContain("receipt_recorded_elsewhere");
  });

  it("wallet credit is left out: only real payments count, whatever the Balances core says", async () => {
    mocks.balancesRepo.findCore.mockResolvedValue({ paidPence: 999999, isLive: true });
    const out = await isellCheckService.submitFromReader("org-1", null, read(), NOW);
    expect(out).toMatchObject({ kind: "stored", created: 2 });
  });

  it("a lump that cannot be fully replaced is kept, with the reason flagged", async () => {
    mocks.balancesRepo.listPaymentsWithDeleted.mockResolvedValue([fact({ id: "lump", source: "isell", amountPence: 80689, paidAt: "2026-11-20" }), fact({ id: "staff", amountPence: 20000, paidAt: "2026-02-01" })]);
    const out = await isellCheckService.submitFromReader("org-1", null, read({ receipts: [{ id: "1", date: "2026-07-13", method: "Visa Debit", totalPence: 100689, cardFeePence: 0, unapportionedPence: 0 }, { id: "2", date: "2026-08-13", method: "Visa Debit", totalPence: 0, cardFeePence: 0, unapportionedPence: 0 }] }), NOW);
    expect(out).toMatchObject({ kind: "stored", replaced: 0 });
    expect(mocks.balancesRepo.replaceLumpPayment).not.toHaveBeenCalled();
    expect(mocks.checks.insertIfNewest.mock.calls[0][0].serverFlags).toContain("isell_lump_not_replaced");
  });

  it("a receipt dated after today is not recorded", async () => {
    const out = await isellCheckService.submitFromReader("org-1", null, read({ receipts: [{ id: "9", date: "2027-01-05", method: "Visa Debit", totalPence: 5000, cardFeePence: 0, unapportionedPence: 0 }] }), NOW);
    expect(out).toMatchObject({ created: 0 });
    expect(mocks.checks.insertIfNewest.mock.calls[0][0].serverFlags).toContain("isell_receipt_future");
  });

  it("an insert that finds the receipt already stored (a race) is not counted", async () => {
    mocks.balancesRepo.insertReceiptPayment.mockResolvedValue(null);
    const out = await isellCheckService.submitFromReader("org-1", null, read(), NOW);
    expect(out).toMatchObject({ kind: "stored", created: 0 });
    expect(mocks.record).not.toHaveBeenCalled();
  });

  it("refunds are only flagged: nothing is deleted or reduced", async () => {
    await isellCheckService.submitFromReader("org-1", null, read({ refunds: [{ id: "9", date: "2026-09-01", method: "Visa Debit", amountPence: 5000 }] }), NOW);
    expect(mocks.checks.insertIfNewest.mock.calls[0][0].serverFlags).toContain("isell_refund_seen");
    expect(mocks.checks.insertIfNewest.mock.calls[0][0].refunds).toHaveLength(1);
  });
});

describe("enqueueReceiptBackfill", () => {
  it("queues reader reads only for upcoming, live bookings of reader agencies with a valid ref, and counts every skip honestly", async () => {
    mocks.balancesRepo.listBookingsWithLumpPayments.mockResolvedValue([
      { orgId: "org-1", bookingId: "b1", haysRef: "HAY-6435106" },
      { orgId: "org-2", bookingId: "b2", haysRef: "HAY-6435106" },
      { orgId: "org-1", bookingId: "b3", haysRef: "HAY-6435106" },
      { orgId: "org-1", bookingId: "b4", haysRef: "HAY-6435106" },
    ]);
    mocks.settings.resolve.mockImplementation(async (orgId: string) => ({ mode: orgId === "org-1" ? "reader" : "byo_grok" }));
    mocks.checks.findLiveInOrg.mockImplementation(async (_o: string, ids: string[]) => (ids[0] === "b3" ? [] : ids[0] === "b4" ? [{ ...booking, bookingId: "b4", haysRef: "hay-6435106" }] : [booking]));
    expect(await isellCheckService.enqueueReceiptBackfill(NOW)).toEqual({ withLumps: 4, queued: 1, skippedNotReader: 1, skippedNotLive: 1, skippedNoRef: 1 });
    // Only upcoming bookings are asked for: the London day goes to the query.
    expect(mocks.balancesRepo.listBookingsWithLumpPayments).toHaveBeenCalledWith("2026-12-21");
    expect(mocks.requests.upsertManual).toHaveBeenCalledTimes(1);
    expect(mocks.requests.upsertManual).toHaveBeenCalledWith({ orgId: "org-1", bookingId: "b1", haysRef: "HAY-6435106", todayYmd: "2026-12-21", now: NOW, dispatchStatus: "reader" });
    expect(mocks.settings.resolve).toHaveBeenCalledTimes(2);
  });
});
