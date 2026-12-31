import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Scope } from "../../utils/scope";

const mocks = vi.hoisted(() => ({
  checks: { inTransaction: vi.fn(), latestForBooking: vi.fn() },
  service: { currentFigures: vi.fn(), forBooking: vi.fn() },
  balancesRepo: { findCore: vi.fn(), lockState: vi.fn(), findUserName: vi.fn(), setDueOverride: vi.fn(), insertDueChange: vi.fn() },
  updateBooking: vi.fn(),
  refreshPerPerson: vi.fn(),
  assertBookingWritable: vi.fn(),
  recordEntity: vi.fn(),
}));
vi.mock("./isell-check.repository", () => ({ isellCheckRepository: mocks.checks }));
vi.mock("./isell-check.service", () => ({ isellCheckService: mocks.service }));
vi.mock("../balances/balances.repository", () => ({ balancesRepository: mocks.balancesRepo }));
vi.mock("../booking/booking.service", () => ({ bookingService: { updateBooking: mocks.updateBooking } }));
vi.mock("../quote/quote-price-per-person.service", () => ({ refreshBookingPricePerPerson: mocks.refreshPerPerson }));
vi.mock("../booking/booking-access", () => ({ assertBookingWritable: mocks.assertBookingWritable }));
vi.mock("../activity-log/activity-log.service", () => ({ activityLogService: { recordEntity: mocks.recordEntity } }));

import { AppError } from "../../utils/error-handler";
import { isellCheckOverrideService } from "./isell-check-override.service";

const scope = (over: Partial<Scope> = {}): Scope => ({ orgId: "o", userId: "u1", orgRole: "agent", ...over }) as Scope;
const check = (over: Record<string, unknown> = {}) => ({ id: "c1", haysRef: "HAY-1000001", isellTotalCost: "2400.00", grossTotalPrice: "2500.00", isellProfit: "300.00", paymentDueDate: "2027-06-01", ...over });
const figures = (over: Record<string, unknown> = {}) => ({ salesPence: 200000, discountPence: 5000, serviceChargePence: 2000, packageCommissionPence: 20000, lineCommissionPence: 4000, extrasPence: 10000, upsellsPence: 3000, dueDate: "2027-05-01", travelDate: "2027-08-01", isLive: true, ...over });
const apply = (checkId = "c1", s: Scope = scope()) => isellCheckOverrideService.apply(s, "b1", checkId, new Date("2026-12-30T12:00:00Z"));

beforeEach(() => {
  vi.resetAllMocks();
  mocks.checks.inTransaction.mockImplementation(async (fn: () => Promise<unknown>) => fn());
  mocks.checks.latestForBooking.mockResolvedValue(check());
  mocks.service.currentFigures.mockResolvedValue(figures());
  mocks.service.forBooking.mockResolvedValue({ latest: null });
  mocks.balancesRepo.findCore.mockResolvedValue({ bookingId: "b1" });
  mocks.balancesRepo.findUserName.mockResolvedValue("Sam");
});

const nothingWritten = () => {
  expect(mocks.updateBooking).not.toHaveBeenCalled();
  expect(mocks.balancesRepo.setDueOverride).not.toHaveBeenCalled();
  expect(mocks.balancesRepo.insertDueChange).not.toHaveBeenCalled();
  expect(mocks.recordEntity).not.toHaveBeenCalled();
};

describe("applying iSell's figures", () => {
  it("writes price and commission so the whole booking equals iSell, zeroes discount and service charge, in one transaction under the money lock", async () => {
    const out = await apply();
    expect(mocks.checks.inTransaction).toHaveBeenCalledOnce();
    expect(mocks.balancesRepo.lockState).toHaveBeenCalledWith("o", "b1");
    expect(mocks.balancesRepo.lockState.mock.invocationCallOrder[0]).toBeLessThan(mocks.service.currentFigures.mock.invocationCallOrder[0]);
    expect(mocks.updateBooking).toHaveBeenCalledWith("b1", { sales_price: "2300.00", package_commission: "260.00", discounts: "0.00", service_charge: "0.00" }, scope());
    expect(mocks.refreshPerPerson).toHaveBeenCalledWith("b1");
    expect(out).toMatchObject({ notice: null });
  });

  it("sets the due date override without restarting reminders or telling the client, and writes the history row", async () => {
    await apply();
    expect(mocks.balancesRepo.setDueOverride).toHaveBeenCalledWith("o", "b1", "2027-06-01", false, "u1");
    expect(mocks.balancesRepo.insertDueChange).toHaveBeenCalledWith({ orgId: "o", bookingId: "b1", fromDate: "2027-05-01", toDate: "2027-06-01", reason: "Updated from iSell", restartedReminders: false, clientTold: false, clientToldStatus: null, userId: "u1", userName: "Sam" });
  });

  it("records who did it with the before and after figures", async () => {
    await apply();
    expect(mocks.recordEntity).toHaveBeenCalledWith(
      expect.objectContaining({ userId: "u1" }),
      "isell.booking.updated",
      { type: "booking", id: "b1", label: "HAY-1000001" },
      expect.objectContaining({
        metadata: {
          before: { totalPence: 207000, commissionPence: 24000, salesPence: 200000, discountPence: 5000, serviceChargePence: 2000, dueDate: "2027-05-01" },
          after: { totalPence: 240000, commissionPence: 30000, salesPence: 230000, discountPence: 0, serviceChargePence: 0, dueDate: "2027-06-01" },
          checkId: "c1",
        },
      }),
    );
  });

  it("takes a past due date; skips one after travel and says so; leaves ours when iSell has none", async () => {
    mocks.checks.latestForBooking.mockResolvedValue(check({ paymentDueDate: "2025-01-01" }));
    await apply();
    expect(mocks.balancesRepo.setDueOverride).toHaveBeenLastCalledWith("o", "b1", "2025-01-01", false, "u1");
    mocks.balancesRepo.setDueOverride.mockClear();
    mocks.checks.latestForBooking.mockResolvedValue(check({ paymentDueDate: "2027-08-02" }));
    expect((await apply()).notice).toContain("after the travel date");
    mocks.checks.latestForBooking.mockResolvedValue(check({ paymentDueDate: null }));
    expect((await apply()).notice).toBeNull();
    expect(mocks.balancesRepo.setDueOverride).not.toHaveBeenCalled();
  });

  it("409s a check that is no longer the latest, and when there is none", async () => {
    await expect(apply("old")).rejects.toMatchObject({ statusCode: 409, code: "ISELL_OVERRIDE_STALE", message: "iSell has been checked again since. Look at the new figures and try again." });
    mocks.checks.latestForBooking.mockResolvedValue(null);
    await expect(apply()).rejects.toMatchObject({ statusCode: 409 });
    expect(mocks.checks.latestForBooking).toHaveBeenCalledWith("o", "b1");
    nothingWritten();
  });

  it.each([
    ["a booking that is not live", {}, { isLive: false }],
    ["no profit on the check", { isellProfit: null }, {}],
    ["extras above iSell's total", {}, { extrasPence: 240001 }],
    ["line commissions above iSell's profit", {}, { lineCommissionPence: 30001 }],
    ["nothing differing", { paymentDueDate: null }, { salesPence: 233000, discountPence: 5000, serviceChargePence: 2000, packageCommissionPence: 26000 }],
  ])("409s and changes nothing: %s", async (_name, c, f) => {
    mocks.checks.latestForBooking.mockResolvedValue(check(c));
    mocks.service.currentFigures.mockResolvedValue(figures(f));
    await expect(apply()).rejects.toMatchObject({ statusCode: 409, code: "ISELL_OVERRIDE_REFUSED" });
    nothingWritten();
  });

  it("a failure inside rejects the whole call (the transaction rolls back)", async () => {
    mocks.balancesRepo.setDueOverride.mockRejectedValue(new Error("boom"));
    await expect(apply()).rejects.toThrow("boom");
    expect(mocks.recordEntity).not.toHaveBeenCalled();
    expect(mocks.service.forBooking).not.toHaveBeenCalled();
  });
});

describe("who may apply", () => {
  it("refuses with no agency, a social media manager, and anyone who cannot edit the booking", async () => {
    await expect(apply("c1", scope({ orgId: "" }))).rejects.toMatchObject({ statusCode: 403 });
    await expect(apply("c1", scope({ orgRole: "social_media_manager" }))).rejects.toMatchObject({ statusCode: 403 });
    mocks.assertBookingWritable.mockRejectedValue(new AppError("No access to that shop's booking", 403));
    await expect(apply()).rejects.toMatchObject({ statusCode: 403 });
    expect(mocks.balancesRepo.lockState).not.toHaveBeenCalled();
    nothingWritten();
  });

  it("404s a booking of another agency before any lock row is made", async () => {
    mocks.balancesRepo.findCore.mockResolvedValue(null);
    await expect(apply()).rejects.toMatchObject({ statusCode: 404 });
    expect(mocks.balancesRepo.lockState).not.toHaveBeenCalled();
  });
});
