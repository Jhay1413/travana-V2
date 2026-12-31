import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  checks: { findLiveByHaysRef: vi.fn(), findLiveInOrg: vi.fn(), insertIfNewest: vi.fn(), latestForBooking: vi.fn(), listForBooking: vi.fn(), purgeOlderThan: vi.fn(), inTransaction: vi.fn(), listLatestPerBooking: vi.fn() },
  balancesRepo: { lockState: vi.fn(), findCore: vi.fn(), insertPayment: vi.fn() },
  recordActivity: vi.fn(),
  requests: { insertIfAbsent: vi.fn(), findOpenByRef: vi.fn(), listOpenForOrg: vi.fn(), listForBooking: vi.fn(), fulfilOpenForBooking: vi.fn(), isGrokSetUp: vi.fn() },
  settings: { requestBlock: vi.fn() },
  balances: { bookingPayments: vi.fn() },
  assertBookingReadable: vi.fn(),
  assertBookingWritable: vi.fn(),
  findMoneyParts: vi.fn(),
}));
vi.mock("../booking/booking.repository", () => ({ bookingRepository: { findMoneyParts: mocks.findMoneyParts } }));
vi.mock("../isell-settings/isell-settings.service", () => ({ isellSettingsService: mocks.settings }));
vi.mock("./isell-check.repository", () => ({ isellCheckRepository: mocks.checks }));
vi.mock("./isell-check-request.repository", () => ({ isellCheckRequestRepository: mocks.requests }));
vi.mock("../balances/balances.service", () => ({ balancesService: mocks.balances }));
vi.mock("../balances/balances.repository", () => ({ balancesRepository: mocks.balancesRepo }));
vi.mock("../activity-log/activity-log.service", () => ({ activityLogService: { record: mocks.recordActivity } }));
vi.mock("../booking/booking-access", () => ({ assertBookingReadable: mocks.assertBookingReadable, assertBookingWritable: mocks.assertBookingWritable }));

import { hay6740030, hay6765189, overview6740030, withPath } from "./isell-check.fixtures";
import { AppError } from "../../utils/error-handler";
import { isellCheckService } from "./isell-check.service";
import { parseIsellCheck } from "./isell-check.validator";
import type { BookingIsellCheckRow } from "@shared/schema";
import type { Scope } from "../../utils/scope";

function input(raw: Record<string, unknown>) {
  const r = parseIsellCheck(raw);
  if (!r.ok) throw new Error(JSON.stringify(r.errors));
  return r.data;
}
const moneyParts = (over: Record<string, number> = {}) => ({ salesPence: 178508, discountPence: 0, serviceChargePence: 0, packageCommissionPence: 20000, lineCommissionPence: 0, extrasPence: 0, upsellsPence: 0, ...over });
const booking = (id = "b1", ref = "HAY-6765189", partySize = 2) => ({ bookingId: id, haysRef: ref, partySize });
const openReq = (over: Record<string, unknown> = {}) => ({ id: "r1", bookingId: "b1", haysRef: "HAY-6765189", reason: "after_booking", targetDate: "2026-12-20", firstRequestedOn: "2026-12-18", ...over });

beforeEach(() => {
  vi.resetAllMocks();
  mocks.checks.findLiveByHaysRef.mockResolvedValue([booking()]);
  mocks.checks.findLiveInOrg.mockResolvedValue([]);
  mocks.checks.insertIfNewest.mockResolvedValue({ id: "c1", first: true });
  mocks.requests.findOpenByRef.mockResolvedValue([]);
  mocks.requests.fulfilOpenForBooking.mockResolvedValue([]);
  mocks.checks.inTransaction.mockImplementation(async (fn: () => Promise<unknown>) => fn());
  mocks.balancesRepo.lockState.mockResolvedValue({ reminderCycle: 0, dueDateOverride: null });
  // Nothing recorded yet by default (no payments, no wallet credit), so a deposit tops it up.
  mocks.balancesRepo.findCore.mockResolvedValue({ paidPence: 0, isLive: true, effectiveDue: "2027-01-30", travelDate: "2027-03-01" });
  // Our own figures: £1,785.08 of package, nothing else.
  mocks.findMoneyParts.mockResolvedValue(moneyParts());
  mocks.balancesRepo.insertPayment.mockResolvedValue("p1");
});

describe("submit: matching inside the token's agency", () => {
  it("matches only within the token's own organisation (the org id goes to the repository, never from the payload)", async () => {
    await isellCheckService.submit("org-A", "tok-A", input(hay6765189()));
    expect(mocks.checks.findLiveByHaysRef).toHaveBeenCalledWith("org-A", "HAY-6765189");
    expect(mocks.requests.findOpenByRef).toHaveBeenCalledWith("org-A", "HAY-6765189");
    expect(mocks.checks.insertIfNewest).toHaveBeenCalledWith(expect.objectContaining({ orgId: "org-A", tokenId: "tok-A", bookingId: "b1" }));
  });

  it("another agency's booking with the same ref is invisible: no match = 404 and nothing stored", async () => {
    mocks.checks.findLiveByHaysRef.mockResolvedValue([]);
    await expect(isellCheckService.submit("org-B", "tok-B", input(hay6765189()))).rejects.toMatchObject({ statusCode: 404, code: "ISELL_BOOKING_NOT_FOUND" });
    expect(mocks.checks.insertIfNewest).not.toHaveBeenCalled();
  });

  it("two live bookings with the ref and no request is ambiguous: 409 and not stored", async () => {
    mocks.checks.findLiveByHaysRef.mockResolvedValue([booking("b1"), booking("b2")]);
    await expect(isellCheckService.submit("org-A", "t", input(hay6765189()))).rejects.toMatchObject({ statusCode: 409, code: "ISELL_BOOKING_AMBIGUOUS" });
    expect(mocks.checks.insertIfNewest).not.toHaveBeenCalled();
  });

  it("an open request pins the exact booking even when the ref matches several", async () => {
    mocks.checks.findLiveByHaysRef.mockResolvedValue([booking("b1"), booking("b2")]);
    mocks.requests.findOpenByRef.mockResolvedValue([openReq({ bookingId: "b2" })]);
    mocks.checks.findLiveInOrg.mockResolvedValue([booking("b2")]);
    const out = await isellCheckService.submit("org-A", "t", input(hay6765189()));
    expect(out.bookingId).toBe("b2");
    expect(mocks.checks.findLiveInOrg).toHaveBeenCalledWith("org-A", ["b2"]);
  });

  it("a request on a booking that is no longer live (or whose ref changed) does not pin; the normal rule applies", async () => {
    mocks.requests.findOpenByRef.mockResolvedValue([openReq({ bookingId: "gone" })]);
    mocks.checks.findLiveInOrg.mockResolvedValue([]);
    const out = await isellCheckService.submit("org-A", "t", input(hay6765189()));
    expect(out.bookingId).toBe("b1");
    mocks.checks.findLiveInOrg.mockResolvedValue([booking("b9", "HAY-1111111")]);
    mocks.requests.findOpenByRef.mockResolvedValue([openReq({ bookingId: "b9" })]);
    const again = await isellCheckService.submit("org-A", "t", input(withPath(hay6765189(), "checked_at", "2026-12-18T10:00:00+00:00")));
    expect(again.bookingId).toBe("b1");
  });

  it("requests pointing at two different live bookings are ambiguous", async () => {
    mocks.requests.findOpenByRef.mockResolvedValue([openReq({ bookingId: "b1" }), openReq({ id: "r2", bookingId: "b2" })]);
    mocks.checks.findLiveInOrg.mockResolvedValue([booking("b1"), booking("b2")]);
    await expect(isellCheckService.submit("org-A", "t", input(hay6765189()))).rejects.toMatchObject({ code: "ISELL_BOOKING_AMBIGUOUS" });
  });
});

describe("submit: storing", () => {
  it("201-style first check = created, later = updated", async () => {
    expect((await isellCheckService.submit("o", "t", input(hay6765189()))).status).toBe("created");
    mocks.checks.insertIfNewest.mockResolvedValue({ id: "c2", first: false });
    expect((await isellCheckService.submit("o", "t", input(hay6765189()))).status).toBe("updated");
  });

  it("a stale check (not newer than the stored one) is a 409 ISELL_CHECK_STALE and fulfils nothing", async () => {
    mocks.checks.insertIfNewest.mockResolvedValue(null);
    await expect(isellCheckService.submit("o", "t", input(hay6765189()))).rejects.toMatchObject({ statusCode: 409, code: "ISELL_CHECK_STALE" });
    expect(mocks.requests.fulfilOpenForBooking).not.toHaveBeenCalled();
  });

  it("stores money as numeric text, keeps Grok's reported values next to the facts, and flags server-side problems", async () => {
    mocks.checks.findLiveByHaysRef.mockResolvedValue([booking("b1", "HAY-6740030", 3)]);
    const out = await isellCheckService.submit("o", "t", input(hay6740030()));
    const row = mocks.checks.insertIfNewest.mock.calls[0][0] as Record<string, unknown>;
    expect(row).toMatchObject({
      grossTotalPrice: "1785.08", grossPackagePrice: "1735.08", depositPaid: "500.00", costingsDeposit: "600.00", balanceDue: "1285.08",
      serviceCharge: "50.00", promoDiscount: "0.00", paymentDueDate: "2027-01-30", departureDate: "2027-05-08",
      emailPresent: false, emailSource: "none", totalPassengers: 4, passengerListCount: 4, leadCount: 1,
    });
    expect(out.serverFlags).toEqual(["costings_deposit_mismatch", "party_differs_from_booking"]);
    expect(row.serverFlags).toEqual(out.serverFlags);
    expect(row.grokFlags).toEqual(hay6740030().flags);
  });

  it("passenger names, dates of birth, email address and account holder are never handed to the repository", async () => {
    await isellCheckService.submit("o", "t", input(hay6765189()));
    const json = JSON.stringify(mocks.checks.insertIfNewest.mock.calls[0][0]);
    for (const secret of ["Diane", "Decosta", "Mark", "1970-01-07", "1973-05-26", "kxwitch", "hotmail", "Mrs Diane Decosta"]) expect(json).not.toContain(secret);
  });

  it("fulfils the booking's open requests using the London date of checked_at", async () => {
    await isellCheckService.submit("o", "t", input(withPath(hay6765189(), "checked_at", "2026-12-18T09:18:00+00:00")));
    expect(mocks.requests.fulfilOpenForBooking).toHaveBeenCalledWith("b1", "c1", "2026-12-18");
    mocks.requests.fulfilOpenForBooking.mockClear();
    // 23:30 UTC on 10 June is already 11 June in London (BST).
    const summer = input(withPath(hay6765189(), "checked_at", "2026-06-10T23:30:00+00:00"));
    await isellCheckService.submit("o", "t", summer);
    expect(mocks.requests.fulfilOpenForBooking).toHaveBeenCalledWith("b1", "c1", "2026-06-11");
  });
});

describe("submitBatch", () => {
  it("answers one status per item in order: created, updated, stale, unmatched, ambiguous, invalid", async () => {
    mocks.checks.findLiveByHaysRef.mockImplementation(async (_org: string, ref: string) => {
      if (ref === "HAY-1000001") return [];
      if (ref === "HAY-1000002") return [booking("x1", ref), booking("x2", ref)];
      return [booking("b1", ref)];
    });
    mocks.checks.insertIfNewest
      .mockResolvedValueOnce({ id: "c1", first: true })
      .mockResolvedValueOnce({ id: "c2", first: false })
      .mockResolvedValueOnce(null);
    const items = [
      parseIsellCheck(hay6765189()),
      parseIsellCheck(withPath(hay6765189(), "checked_at", "2026-12-18T10:00:00+00:00")),
      parseIsellCheck(withPath(hay6765189(), "checked_at", "2026-12-18T08:00:00+00:00")),
      parseIsellCheck(withPath(hay6765189(), "isell_reference", "HAY-1000001")),
      parseIsellCheck(withPath(hay6765189(), "isell_reference", "HAY-1000002")),
      parseIsellCheck(withPath(hay6765189(), "departure_date", "bad")),
    ];
    const results = await isellCheckService.submitBatch("o", "t", items);
    expect(results.map((r) => r.status)).toEqual(["created", "updated", "stale", "unmatched", "ambiguous", "invalid"]);
    expect(results[5]).toMatchObject({ isell_reference: "HAY-6765189", errors: [{ path: "departure_date" }] });
    expect(JSON.stringify(results)).not.toMatch(/Diane|Decosta|kxwitch/);
  });
});

function row(over: Partial<BookingIsellCheckRow> = {}): BookingIsellCheckRow {
  return {
    id: "c1", scope: "full", orgId: "o", bookingId: "b1", haysRef: "HAY-6740030", tokenId: "t", checkedAt: new Date("2026-12-15T13:15:00Z"), receivedAt: new Date("2026-12-15T13:16:00Z"),
    currency: "GBP", grossPackagePrice: "1735.08", grossTotalPrice: "1785.08", serviceCharge: "50.00", promoDiscount: "0.00", depositPaid: "500.00", depositMethod: "Cash",
    depositDate: "2026-11-26", costingsDeposit: "600.00", balanceDue: "1285.08", paymentDueDate: "2027-01-30", departureDate: "2027-05-08",
    adults: 2, children: 1, infants: 1, totalPassengers: 4, passengerListCount: 4, leadCount: 1,
    emailPresent: false, emailSource: "none", grokFlags: ["No email"], serverFlags: ["costings_deposit_mismatch"],
    snapshot: { portfolioId: null, hmBookingReference: "1", supplierReference: null, transfersIncluded: false, accommodation: { hotelName: "Flamingo", resort: "Benidorm", nights: 7, roomCode: null, roomType: "Twin", boardBasis: "AI" }, flights: {} as never },
    ...over,
  } as BookingIsellCheckRow;
}
const scope = (over: Partial<Scope> = {}): Scope => ({ orgId: "o", branchId: null, orgRole: "agent", orgRoles: ["agent"], userId: "u", branchType: null, ownsHomeworkerBranch: false, ...over }) as Scope;

describe("read-back and pending", () => {
  it("derives the status when read: the same stored check is due before its date and overdue after", async () => {
    mocks.checks.latestForBooking.mockResolvedValue(row({ paymentDueDate: "2026-12-20" }));
    mocks.checks.findLiveByHaysRef.mockResolvedValue([booking("b1", "HAY-6740030")]);
    const before = await isellCheckService.readBack("o", "HAY-6740030", new Date("2026-12-20T12:00:00Z"));
    expect(before.payments.balance_status).toBe("due");
    const after = await isellCheckService.readBack("o", "hay 6740030", new Date("2026-12-21T00:30:00Z"));
    expect(after.payments.balance_status).toBe("overdue");
    expect(after.payments).toMatchObject({ deposit_paid: 500, balance_due: 1285.08, direct_debit: false });
    expect(after.email_present).toBe(false);
    expect(JSON.stringify(after)).not.toMatch(/@|Casey|Leigh/);
  });

  it("a check with no iSell due date reads back null for the date and no status (never due or overdue)", async () => {
    mocks.checks.latestForBooking.mockResolvedValue(row({ scope: "receipts", paymentDueDate: null }));
    mocks.checks.findLiveByHaysRef.mockResolvedValue([booking("b1", "HAY-6740030")]);
    const out = await isellCheckService.readBack("o", "HAY-6740030", new Date("2026-12-21T12:00:00Z"));
    expect(out.payment_due_date).toBeNull();
    expect(out.payments).toMatchObject({ balance_status: null, direct_debit: false });
  });

  it("derives direct debit from the dates alone (Grok's reported value is not stored)", async () => {
    // Due 2027-03-20, departure 2027-05-08: 49 days before = direct debit...
    mocks.checks.latestForBooking.mockResolvedValue(row({ paymentDueDate: "2027-03-20" }));
    mocks.checks.findLiveByHaysRef.mockResolvedValue([booking("b1", "HAY-6740030")]);
    const out = await isellCheckService.readBack("o", "HAY-6740030");
    expect(out.payments.direct_debit).toBe(true);
    // ...and 98 days before (2027-01-30) is not.
    mocks.checks.latestForBooking.mockResolvedValue(row({ paymentDueDate: "2027-01-30" }));
    expect((await isellCheckService.readBack("o", "HAY-6740030")).payments.direct_debit).toBe(false);
  });

  it("404 for no booking / no check, 409 ambiguous, 400 for a bad ref", async () => {
    mocks.checks.findLiveByHaysRef.mockResolvedValue([]);
    await expect(isellCheckService.readBack("o", "HAY-6740030")).rejects.toMatchObject({ statusCode: 404 });
    mocks.checks.findLiveByHaysRef.mockResolvedValue([booking("b1"), booking("b2")]);
    await expect(isellCheckService.readBack("o", "HAY-6740030")).rejects.toMatchObject({ statusCode: 409 });
    mocks.checks.findLiveByHaysRef.mockResolvedValue([booking("b1")]);
    mocks.checks.latestForBooking.mockResolvedValue(null);
    await expect(isellCheckService.readBack("o", "HAY-6740030")).rejects.toMatchObject({ statusCode: 404, code: "ISELL_NO_CHECK" });
    await expect(isellCheckService.readBack("o", "junk")).rejects.toMatchObject({ statusCode: 400 });
  });

  it("pending checks list ref, reason and date only, once each, for the token's agency", async () => {
    mocks.requests.listOpenForOrg.mockResolvedValue([openReq(), openReq({ id: "r2" }), openReq({ id: "r3", reason: "pre_balance", targetDate: "2027-01-02" })]);
    const out = await isellCheckService.pendingChecks("org-A");
    expect(mocks.requests.listOpenForOrg).toHaveBeenCalledWith("org-A", expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/));
    expect(out).toEqual([
      { hays_ref: "HAY-6765189", reason: "after_booking", target_date: "2026-12-20" },
      { hays_ref: "HAY-6765189", reason: "pre_balance", target_date: "2027-01-02" },
    ]);
  });
});

describe("forBooking (the booking panel)", () => {
  const ours = { totalPence: 178508, paidPence: 60000, stillToPayPence: 118508, dueDate: "2027-01-30", paidInFull: false, paidVia: null, payments: [] };

  it("is read-gated like the booking and fails closed with no agency", async () => {
    await expect(isellCheckService.forBooking(scope({ orgId: "" }), "b1")).rejects.toMatchObject({ statusCode: 403 });
    expect(mocks.assertBookingReadable).not.toHaveBeenCalled();
    mocks.assertBookingReadable.mockRejectedValue(Object.assign(new Error("Booking not found"), { statusCode: 404 }));
    await expect(isellCheckService.forBooking(scope(), "b1")).rejects.toMatchObject({ statusCode: 404 });
    expect(mocks.checks.listForBooking).not.toHaveBeenCalled();
  });

  it("a check with no iSell due date shows null (Not set), no status, and no due-date difference", async () => {
    mocks.assertBookingReadable.mockResolvedValue(undefined);
    mocks.balances.bookingPayments.mockResolvedValue(ours);
    mocks.checks.listForBooking.mockResolvedValue([row({ scope: "receipts", paymentDueDate: null })]);
    mocks.requests.listForBooking.mockResolvedValue([]);
    mocks.settings.requestBlock.mockResolvedValue(null);
    const out = await isellCheckService.forBooking(scope(), "b1", new Date("2026-12-18T12:00:00Z"));
    expect(out.latest).toMatchObject({ paymentDueDate: null, balanceStatus: null, directDebit: false });
    expect(out.comparison?.find((l) => l.field === "dueDate")).toMatchObject({ theirs: null, differs: false });
  });

  it("returns latest, history, the comparison with our figures and the request states", async () => {
    mocks.assertBookingReadable.mockResolvedValue(undefined);
    mocks.balances.bookingPayments.mockResolvedValue(ours);
    mocks.checks.listForBooking.mockResolvedValue([row({ id: "c2", checkedAt: new Date("2026-12-15T13:15:00Z") }), row({ id: "c1", checkedAt: new Date("2026-12-01T10:00:00Z") })]);
    mocks.requests.listForBooking.mockResolvedValue([
      { id: "r1", reason: "after_booking", targetDate: "2026-11-28", firstRequestedOn: "2026-11-28", createdAt: new Date("2026-11-28T07:00:00Z"), fulfilledAt: new Date(), expiredAt: null, attempts: 1, dispatchStatus: "sent" },
      { id: "r2", reason: "pre_balance", targetDate: "2026-12-30", firstRequestedOn: "2026-12-30", createdAt: new Date("2026-12-30T07:00:00Z"), fulfilledAt: null, expiredAt: new Date(), attempts: 3, dispatchStatus: "failed" },
      { id: "r3", reason: "pre_balance", targetDate: "2027-01-02", firstRequestedOn: "2027-01-02", createdAt: new Date("2027-01-02T07:00:00Z"), fulfilledAt: null, expiredAt: null, attempts: 0, dispatchStatus: "not_configured" },
    ]);
    mocks.settings.requestBlock.mockResolvedValue(null);
    const out = await isellCheckService.forBooking(scope(), "b1", new Date("2026-12-18T12:00:00Z"));
    expect(mocks.balances.bookingPayments).toHaveBeenCalledWith(expect.objectContaining({ orgId: "o" }), "b1", expect.any(Date));
    // History window is 24 months: the cutoff handed to the repository is two years back.
    expect((mocks.checks.listForBooking.mock.calls[0][2] as Date).toISOString().slice(0, 10)).toBe("2024-12-18");
    expect(out.latest?.id).toBe("c2");
    expect(out.history.map((h) => h.id)).toEqual(["c2", "c1"]);
    expect(out.latest).toMatchObject({ balanceStatus: "due", balanceDuePence: 128508, serverFlags: [{ code: "costings_deposit_mismatch", message: expect.stringContaining("Costings deposit") }] });
    expect(out.comparison).toEqual([
      { field: "total", label: "Total price", ours: 178508, theirs: 178508, unit: "pence", differs: false },
      { field: "commission", label: "Commission", ours: 20000, theirs: null, unit: "pence", differs: false },
      { field: "paid", label: "Paid so far", ours: 60000, theirs: 50000, unit: "pence", differs: true },
      { field: "stillToPay", label: "Still to pay", ours: 118508, theirs: 128508, unit: "pence", differs: true },
      { field: "dueDate", label: "Balance due date", ours: "2027-01-30", theirs: "2027-01-30", unit: "date", differs: false },
    ]);
    expect(out.requests.map((r) => r.status)).toEqual(["fulfilled", "no_reply", "open"]);
    expect(out.requests[0].requestedAt).toBe("2026-11-28T07:00:00.000Z");
    expect(out.grokSetUp).toBe(true);
    expect(out.requestBlock).toBeNull();
    expect(mocks.settings.requestBlock).toHaveBeenCalledWith("o");
  });

  it("with no check yet: no latest, no comparison, requests still shown", async () => {
    mocks.assertBookingReadable.mockResolvedValue(undefined);
    mocks.balances.bookingPayments.mockResolvedValue(ours);
    mocks.checks.listForBooking.mockResolvedValue([]);
    mocks.requests.listForBooking.mockResolvedValue([]);
    mocks.settings.requestBlock.mockResolvedValue(null);
    const out = await isellCheckService.forBooking(scope(), "b1");
    const block = { code: "ISELL_PLATFORM_PAUSED", message: "iSell paused: Travana needs a login code — contact support" };
    mocks.settings.requestBlock.mockResolvedValue(block);
    const empty = await isellCheckService.forBooking(scope(), "b1");
    expect(empty).toEqual({ latest: null, latestFull: null, history: [], comparison: null, override: expect.objectContaining({ available: false, block: "no_check" }), requests: [], grokSetUp: false, requestBlock: block, paidWarning: null });
  });
});

describe("forBooking: comparison and Update from iSell", () => {
  const ours = { totalPence: 203508, paidPence: 60000, stillToPayPence: 143508, dueDate: "2027-01-30", paidInFull: false, paidVia: null, payments: [] };
  const NOW = new Date("2026-12-18T12:00:00Z");
  const arrange = (check: Record<string, unknown>) => {
    mocks.balances.bookingPayments.mockResolvedValue(ours);
    mocks.checks.listForBooking.mockResolvedValue([row({ id: "c9", isellTotalCost: "1800.00", isellProfit: "250.00", ...check })]);
    mocks.requests.listForBooking.mockResolvedValue([]);
    mocks.settings.requestBlock.mockResolvedValue(null);
    mocks.findMoneyParts.mockResolvedValue(moneyParts({ lineCommissionPence: 1000, upsellsPence: 25000 }));
  };

  it("compares our total without upsells with iSell's Total Cost, says so, and adds a commission line", async () => {
    arrange({});
    const out = await isellCheckService.forBooking(scope(), "b1", NOW);
    expect(out.latest).toMatchObject({ totalCostPence: 180000, profitPence: 25000 });
    expect(out.comparison?.[0]).toEqual({ field: "total", label: "Total price", ours: 178508, theirs: 180000, unit: "pence", differs: true, note: "Not counting upsells of £250" });
    expect(out.comparison?.[1]).toEqual({ field: "commission", label: "Commission", ours: 21000, theirs: 25000, unit: "pence", differs: true });
    expect(out.override).toMatchObject({ available: true, checkId: "c9", before: { totalPence: 178508, commissionPence: 21000 }, after: { totalPence: 180000, commissionPence: 25000 } });
  });

  it("falls back to the gross total when Total Cost was not read", async () => {
    arrange({ isellTotalCost: null, grossTotalPrice: "1900.00" });
    const out = await isellCheckService.forBooking(scope(), "b1", NOW);
    expect(out.comparison?.[0]).toMatchObject({ theirs: 190000 });
  });

  it("with no profit yet: not available, with the reason", async () => {
    arrange({ isellProfit: null });
    const out = await isellCheckService.forBooking(scope(), "b1", NOW);
    expect(out.override).toMatchObject({ available: false, block: "no_profit", reason: "Press Check iSell now to read iSell's profit first." });
  });

  it("a caller who cannot edit the booking, or a social media manager, is not offered it", async () => {
    arrange({});
    mocks.assertBookingWritable.mockRejectedValue(new AppError("No access to that shop's booking", 403));
    expect((await isellCheckService.forBooking(scope(), "b1", NOW)).override).toMatchObject({ available: false, block: "no_access", before: null });
    mocks.assertBookingWritable.mockResolvedValue(undefined);
    expect((await isellCheckService.forBooking(scope({ orgRole: "social_media_manager" }), "b1", NOW)).override.available).toBe(false);
  });
});

describe("payments from iSell: top Travana's record up to iSell's figure, under the money lock", () => {
  const withDeposit = (pounds: number, over: Record<string, unknown> = {}) => {
    let body = withPath(hay6765189(), "payments.deposit_paid", pounds);
    for (const [path, value] of Object.entries(over)) body = withPath(body, path, value);
    return body;
  };

  it("staff recorded £500, iSell £1,864.56: ONE payment of £1,364.56, marked from iSell, no user, linked to the check", async () => {
    mocks.balancesRepo.findCore.mockResolvedValue({ paidPence: 50000, isLive: true });
    await isellCheckService.submit("o", "t", input(withDeposit(1864.56, { "payments.deposit_method": "Visa Debit", "payments.deposit_date": "2026-12-15" })));
    expect(mocks.balancesRepo.insertPayment).toHaveBeenCalledTimes(1);
    expect(mocks.balancesRepo.insertPayment).toHaveBeenCalledWith({
      orgId: "o",
      bookingId: "b1",
      amountPence: 136456,
      method: "card",
      paidAt: "2026-12-15",
      note: expect.stringMatching(/^From iSell check \d{1,2} \w{3} 20\d\d$/),
      userId: null,
      userName: "iSell",
      source: "isell",
      isellCheckId: "c1",
    });
  });

  it("is logged in the activity log with the amount only", async () => {
    mocks.balancesRepo.findCore.mockResolvedValue({ paidPence: 50000, isLive: true });
    await isellCheckService.submit("o", "t", input(withDeposit(1864.56)));
    expect(mocks.recordActivity).toHaveBeenCalledWith(
      { orgId: "o", userId: null },
      expect.objectContaining({ action: "isell.payment.recorded", entityType: "booking", entityId: "b1", metadata: { amountPence: 136456 } }),
    );
    expect(JSON.stringify(mocks.recordActivity.mock.calls)).not.toMatch(/Decosta|kxwitch|Visa|Cash/);
  });

  it("uses the London day of the check when iSell gave no deposit date", async () => {
    mocks.balancesRepo.findCore.mockResolvedValue({ paidPence: 0, isLive: true });
    await isellCheckService.submit("o", "t", input(withDeposit(500, { "payments.deposit_date": null, checked_at: "2026-06-30T23:30:00+00:00" })));
    expect(mocks.balancesRepo.insertPayment.mock.calls[0][0]).toMatchObject({ paidAt: "2026-07-01", amountPence: 50000 });
  });

  it("keeps the raw method text in the note only when it cannot be mapped", async () => {
    await isellCheckService.submit("o", "t", input(withDeposit(500, { "payments.deposit_method": "Voucher" })));
    expect(mocks.balancesRepo.insertPayment.mock.calls[0][0]).toMatchObject({ method: "card", note: expect.stringContaining("(method: Voucher)") });
  });

  it("equal to what is recorded: no payment", async () => {
    mocks.balancesRepo.findCore.mockResolvedValue({ paidPence: 50000, isLive: true });
    await isellCheckService.submit("o", "t", input(withDeposit(500)));
    expect(mocks.balancesRepo.insertPayment).not.toHaveBeenCalled();
  });

  it("iSell shows LESS: no payment is created or changed, and the stored check carries the paid_less_than_recorded flag", async () => {
    mocks.balancesRepo.findCore.mockResolvedValue({ paidPence: 60000, isLive: true });
    const out = await isellCheckService.submit("o", "t", input(withDeposit(500)));
    expect(mocks.balancesRepo.insertPayment).not.toHaveBeenCalled();
    expect(out.serverFlags).toContain("paid_less_than_recorded");
    expect((mocks.checks.insertIfNewest.mock.calls[0][0] as { serverFlags: string[] }).serverFlags).toContain("paid_less_than_recorded");
  });

  it("a replayed or stale check creates no payment (it is not stored)", async () => {
    mocks.checks.insertIfNewest.mockResolvedValue(null);
    mocks.balancesRepo.findCore.mockResolvedValue({ paidPence: 0, isLive: true });
    await expect(isellCheckService.submit("o", "t", input(withDeposit(500)))).rejects.toMatchObject({ statusCode: 409 });
    expect(mocks.balancesRepo.insertPayment).not.toHaveBeenCalled();
    expect(mocks.recordActivity).not.toHaveBeenCalled();
  });

  it("the second delivery of the same check (recorded now equals iSell) adds nothing", async () => {
    mocks.balancesRepo.findCore.mockResolvedValueOnce({ paidPence: 0, isLive: true }).mockResolvedValueOnce({ paidPence: 50000, isLive: true });
    await isellCheckService.submit("o", "t", input(withDeposit(500)));
    await isellCheckService.submit("o", "t", input(withDeposit(500)));
    expect(mocks.balancesRepo.insertPayment).toHaveBeenCalledTimes(1);
  });

  it("takes the booking's money lock first, inside one transaction, before the check is inserted and the payment is made", async () => {
    await isellCheckService.submit("o", "t", input(withDeposit(500)));
    expect(mocks.checks.inTransaction).toHaveBeenCalledTimes(1);
    expect(mocks.balancesRepo.lockState).toHaveBeenCalledWith("o", "b1");
    const order = (m: { mock: { invocationCallOrder: number[] } }) => m.mock.invocationCallOrder[0];
    expect(order(mocks.balancesRepo.lockState)).toBeLessThan(order(mocks.balancesRepo.findCore));
    expect(order(mocks.balancesRepo.findCore)).toBeLessThan(order(mocks.checks.insertIfNewest));
    expect(order(mocks.checks.insertIfNewest)).toBeLessThan(order(mocks.balancesRepo.insertPayment));
  });

  it("batch: each stored item tops up on its own; an unmatched or invalid item creates nothing", async () => {
    mocks.checks.findLiveByHaysRef.mockResolvedValueOnce([booking()]).mockResolvedValueOnce([]);
    const items = [parseIsellCheck(withDeposit(500)), parseIsellCheck(withPath(withDeposit(500), "isell_reference", "HAY-9999999")), parseIsellCheck({ nope: true })];
    const results = await isellCheckService.submitBatch("o", "t", items);
    expect(results.map((r) => r.status)).toEqual(["created", "unmatched", "invalid"]);
    expect(mocks.balancesRepo.insertPayment).toHaveBeenCalledTimes(1);
  });

  it("a booking Balances cannot read (no core) is stored without a payment", async () => {
    mocks.balancesRepo.findCore.mockResolvedValue(null);
    await isellCheckService.submit("o", "t", input(withDeposit(500)));
    expect(mocks.checks.insertIfNewest).toHaveBeenCalled();
    expect(mocks.balancesRepo.insertPayment).not.toHaveBeenCalled();
  });
});

describe("backfillPayments: each booking's newest check, safe to re-run", () => {
  const row = (over: Record<string, unknown> = {}) => ({
    id: "c9", orgId: "o", bookingId: "b1", depositPaid: "500.00", depositMethod: "Cash", depositDate: "2026-11-26", checkedAt: new Date("2026-12-15T13:15:00Z"), ...over,
  });

  it("tops up, leaves matching and over-recorded bookings alone, skips bookings that are not live", async () => {
    mocks.checks.listLatestPerBooking.mockResolvedValue([row({ bookingId: "b1" }), row({ bookingId: "b2" }), row({ bookingId: "b3" }), row({ bookingId: "b4" })]);
    mocks.balancesRepo.findCore
      .mockResolvedValueOnce({ paidPence: 0, isLive: true })
      .mockResolvedValueOnce({ paidPence: 50000, isLive: true })
      .mockResolvedValueOnce({ paidPence: 90000, isLive: true })
      .mockResolvedValueOnce({ paidPence: 0, isLive: false });
    const out = await isellCheckService.backfillPayments(new Date("2026-12-18T10:00:00Z"));
    expect(out).toEqual({ checked: 4, created: 1, createdPence: 50000, lessThanRecorded: 1, skipped: 1 });
    expect(mocks.balancesRepo.insertPayment).toHaveBeenCalledTimes(1);
    expect(mocks.balancesRepo.insertPayment.mock.calls[0][0]).toMatchObject({ bookingId: "b1", amountPence: 50000, method: "cash", paidAt: "2026-11-26", source: "isell", isellCheckId: "c9" });
  });

  it("a second run creates nothing once the payments exist", async () => {
    mocks.checks.listLatestPerBooking.mockResolvedValue([row()]);
    mocks.balancesRepo.findCore.mockResolvedValue({ paidPence: 50000, isLive: true });
    expect((await isellCheckService.backfillPayments()).created).toBe(0);
    expect(mocks.balancesRepo.insertPayment).not.toHaveBeenCalled();
  });

  it("one failing booking does not stop the rest", async () => {
    mocks.checks.listLatestPerBooking.mockResolvedValue([row({ bookingId: "b1" }), row({ bookingId: "b2" })]);
    mocks.balancesRepo.lockState.mockRejectedValueOnce(new Error("boom")).mockResolvedValue({ reminderCycle: 0, dueDateOverride: null });
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const out = await isellCheckService.backfillPayments();
    expect(out).toMatchObject({ checked: 2, created: 1, skipped: 1 });
  });
});

describe("forBooking: the paid warning is derived, never stored", () => {
  it("raises it when Travana has more recorded than the latest check shows, with both figures", async () => {
    mocks.assertBookingReadable.mockResolvedValue(undefined);
    mocks.balances.bookingPayments.mockResolvedValue({ totalPence: 178508, paidPence: 60000, stillToPayPence: 118508, dueDate: "2027-01-30", paidInFull: false, paidVia: null, payments: [] });
    mocks.checks.listForBooking.mockResolvedValue([row({ serverFlags: ["paid_less_than_recorded"] })]); // iSell deposit £500.00
    mocks.requests.listForBooking.mockResolvedValue([]);
    mocks.settings.requestBlock.mockResolvedValue(null);
    const out = await isellCheckService.forBooking(scope(), "b1", new Date("2026-12-18T12:00:00Z"));
    expect(out.paidWarning).toEqual({ isellPence: 50000, recordedPence: 60000, message: "iSell shows £500 paid, Travana has £600 recorded" });
    expect(out.latest?.serverFlags).toEqual([{ code: "paid_less_than_recorded", message: "iSell shows £500 paid, Travana has £600 recorded" }]);
  });

  it("no warning when recorded is equal or lower, or there is no check", async () => {
    mocks.assertBookingReadable.mockResolvedValue(undefined);
    mocks.requests.listForBooking.mockResolvedValue([]);
    mocks.settings.requestBlock.mockResolvedValue(null);
    mocks.balances.bookingPayments.mockResolvedValue({ totalPence: 178508, paidPence: 50000, stillToPayPence: 0, dueDate: "2027-01-30", paidInFull: false, paidVia: null, payments: [] });
    mocks.checks.listForBooking.mockResolvedValue([row()]);
    expect((await isellCheckService.forBooking(scope(), "b1")).paidWarning).toBeNull();
    mocks.checks.listForBooking.mockResolvedValue([]);
    expect((await isellCheckService.forBooking(scope(), "b1")).paidWarning).toBeNull();
  });
});

describe("retention", () => {
  it("purges checks older than 24 months", async () => {
    mocks.checks.purgeOlderThan.mockResolvedValue(3);
    expect(await isellCheckService.purgeExpired(new Date("2026-12-18T03:45:00Z"))).toBe(3);
    expect((mocks.checks.purgeOlderThan.mock.calls[0][0] as Date).toISOString().slice(0, 10)).toBe("2024-12-18");
  });
});

describe("overview checks", () => {
  it("stores an overview row: scope overview, money and dates only, the booking-detail columns null", async () => {
    mocks.checks.findLiveByHaysRef.mockResolvedValue([booking("b1", "HAY-6740030", 4)]);
    const out = await isellCheckService.submit("o", "t", input(overview6740030()));
    const stored = mocks.checks.insertIfNewest.mock.calls[0][0] as Record<string, unknown>;
    expect(stored).toMatchObject({
      scope: "overview", depositPaid: "500.00", balanceDue: "1285.08", paymentDueDate: "2027-01-30", departureDate: "2027-05-08",
      grossPackagePrice: null, grossTotalPrice: null, adults: null, children: null, infants: null, totalPassengers: null,
      passengerListCount: null, leadCount: null, emailPresent: null, emailSource: null, snapshot: null, costingsDeposit: null,
    });
    // No passenger / costings / party flags for an overview check.
    expect(out.serverFlags).toEqual([]);
  });

  it("raises only due_after_departure, paid_less_than_recorded and (with a total) totals_mismatch", async () => {
    mocks.balancesRepo.findCore.mockResolvedValue({ paidPence: 90000, isLive: true });
    let body = withPath(overview6740030(), "payment_due_date", "2027-06-01");
    body = withPath(body, "pricing", { currency: "GBP", gross_total_price: 2000 });
    const out = await isellCheckService.submit("o", "t", input(body));
    expect(out.serverFlags).toEqual(["totals_mismatch", "due_after_departure", "paid_less_than_recorded"]);
  });

  it("tops Travana up to the Overview amount paid, with the check day and no method text", async () => {
    mocks.balancesRepo.findCore.mockResolvedValue({ paidPence: 20000, isLive: true });
    await isellCheckService.submit("o", "t", input(overview6740030()));
    expect(mocks.balancesRepo.insertPayment).toHaveBeenCalledTimes(1);
    expect(mocks.balancesRepo.insertPayment.mock.calls[0][0]).toMatchObject({ amountPence: 30000, source: "isell", userName: "iSell", paidAt: "2026-12-20", isellCheckId: "c1", note: "From iSell check 20 Dec 2026 — method and date not read from iSell", method: "card", paidAt: "2026-12-20" });
  });

  it("an overview check that shows method and date records them exactly like a full check, with a plain note", async () => {
    mocks.balancesRepo.findCore.mockResolvedValue({ paidPence: 0, isLive: true });
    await isellCheckService.submit("o", "t", input(withPath(withPath(overview6740030(), "payments.deposit_method", "Cash"), "payments.deposit_date", "2026-11-26")));
    expect(mocks.balancesRepo.insertPayment.mock.calls[0][0]).toMatchObject({ method: "cash", paidAt: "2026-11-26", note: "From iSell check 20 Dec 2026" });
  });

  it("never reduces what is recorded when iSell shows less paid", async () => {
    mocks.balancesRepo.findCore.mockResolvedValue({ paidPence: 80000, isLive: true });
    await isellCheckService.submit("o", "t", input(overview6740030()));
    expect(mocks.balancesRepo.insertPayment).not.toHaveBeenCalled();
  });

  it("forBooking merges: money from the newest overview check, hotel and party from the newest full check", async () => {
    mocks.assertBookingReadable.mockResolvedValue(undefined);
    mocks.balances.bookingPayments.mockResolvedValue({ totalPence: 178508, paidPence: 60000, stillToPayPence: 118508, dueDate: "2027-01-30", paidInFull: false, paidVia: null, payments: [] });
    const overview = row({ id: "c3", scope: "overview", checkedAt: new Date("2026-12-20T09:00:00Z"), grossPackagePrice: null, grossTotalPrice: null, adults: null, children: null, infants: null, totalPassengers: null, passengerListCount: null, leadCount: null, emailPresent: null, emailSource: null, snapshot: null, costingsDeposit: null, depositMethod: null, depositDate: null, serverFlags: [], grokFlags: [] });
    mocks.checks.listForBooking.mockResolvedValue([overview, row({ id: "c2" })]);
    mocks.requests.listForBooking.mockResolvedValue([]);
    mocks.settings.requestBlock.mockResolvedValue(null);
    const out = await isellCheckService.forBooking(scope(), "b1", new Date("2026-12-21T12:00:00Z"));
    expect(out.latest).toMatchObject({ id: "c3", scope: "overview", grossTotalPence: null, party: null, emailPresent: null, hotelName: null, resort: null });
    expect(out.latestFull).toMatchObject({ id: "c2", scope: "full", hotelName: "Flamingo", resort: "Benidorm", party: { total: 4 } });
    // The overview check showed no total, and an older full check's total is NOT borrowed; paid comes from the overview check.
    expect(out.comparison?.find((l) => l.field === "total")).toMatchObject({ theirs: null, differs: false });
    expect(out.comparison?.find((l) => l.field === "paid")).toMatchObject({ theirs: 50000, differs: true });
  });

  it("with an overview check only: latestFull is null and the total line shows ours with no iSell figure", async () => {
    mocks.assertBookingReadable.mockResolvedValue(undefined);
    mocks.balances.bookingPayments.mockResolvedValue({ totalPence: 178508, paidPence: 50000, stillToPayPence: 128508, dueDate: "2027-01-30", paidInFull: false, paidVia: null, payments: [] });
    mocks.checks.listForBooking.mockResolvedValue([row({ id: "c3", scope: "overview", grossTotalPrice: null, grossPackagePrice: null, adults: null, children: null, infants: null, totalPassengers: null, emailPresent: null, snapshot: null })]);
    mocks.requests.listForBooking.mockResolvedValue([]);
    mocks.settings.requestBlock.mockResolvedValue(null);
    const out = await isellCheckService.forBooking(scope(), "b1", new Date("2026-12-21T12:00:00Z"));
    expect(out.latestFull).toBeNull();
    expect(out.comparison?.[0]).toEqual({ field: "total", label: "Total price", ours: 178508, theirs: null, unit: "pence", differs: false });
  });

  it("when the latest check is full, latestFull is that same check", async () => {
    mocks.assertBookingReadable.mockResolvedValue(undefined);
    mocks.balances.bookingPayments.mockResolvedValue({ totalPence: 178508, paidPence: 50000, stillToPayPence: 128508, dueDate: "2027-01-30", paidInFull: false, paidVia: null, payments: [] });
    mocks.checks.listForBooking.mockResolvedValue([row({ id: "c2" })]);
    mocks.requests.listForBooking.mockResolvedValue([]);
    mocks.settings.requestBlock.mockResolvedValue(null);
    const out = await isellCheckService.forBooking(scope(), "b1");
    expect(out.latestFull?.id).toBe(out.latest?.id);
  });

  it("read-back of an overview check has no party or email and a null total when none was shown", async () => {
    mocks.checks.findLiveByHaysRef.mockResolvedValue([booking("b1", "HAY-6740030")]);
    mocks.checks.latestForBooking.mockResolvedValue(row({ scope: "overview", grossTotalPrice: null, grossPackagePrice: null, adults: null, children: null, infants: null, totalPassengers: null, emailPresent: null, snapshot: null }));
    const out = await isellCheckService.readBack("o", "HAY-6740030");
    expect(out).toMatchObject({ scope: "overview", party: null, email_present: null, pricing: { currency: "GBP", gross_total_price: null } });
  });
});
