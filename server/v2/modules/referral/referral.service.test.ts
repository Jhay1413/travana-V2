import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("./referral.repository", () => ({
  referralRepository: {
    findById: vi.fn(),
    findByIdWithOrg: vi.fn(),
    findByTransactionId: vi.fn(),
    findByReferrerClientId: vi.fn(),
    findDueForAutoApproval: vi.fn(),
    findAll: vi.fn(),
    clientBelongsToOrg: vi.fn(),
    create: vi.fn(),
    update: vi.fn(),
    updateStatus: vi.fn(),
    delete: vi.fn(),
    voidByTransactionId: vi.fn(),
    voidForLostBooking: vi.fn(),
    wasVoidedBecauseBookingLost: vi.fn(),
    restoreAfterBookingLive: vi.fn(),
  },
}));
vi.mock("../../../services/vipEnrollment.service", () => ({
  vipEnrollmentService: { recalculateTier: vi.fn() },
}));
vi.mock("../wallet/wallet.service", () => ({
  walletService: { addReferralCredit: vi.fn() },
}));
vi.mock("../neon-client/neon-client.repository", () => ({
  neonClientRepository: { findById: vi.fn() },
}));

import { referralService } from "./referral.service";
import { referralRepository } from "./referral.repository";
import { walletService } from "../wallet/wallet.service";
import { vipEnrollmentService } from "../../../services/vipEnrollment.service";
import { neonClientRepository } from "../neon-client/neon-client.repository";

const TRUSTED = { orgId: null } as const;

beforeEach(() => {
  vi.clearAllMocks();
});

describe("referralService.syncForBookingState - the reward follows the booking's current state", () => {
  const LIVE = { booking_status: "BOOKED", is_active: true, travel_date: "2027-03-01", package_commission: "1000" };
  const referral = (status: string, extra: object = {}) => ({ id: "r1", referralStatus: status, referrerClientId: "ref1", commissionRate: "25", ...extra }) as never;

  it.each([
    ["LOST", { booking_status: "LOST", is_active: true }],
    ["cancelled (not active)", { booking_status: "BOOKED", is_active: false }],
  ])("voids a PENDING reward when the booking is %s, with the marker, and recalculates the tier", async (_n, state) => {
    vi.mocked(referralRepository.findByTransactionId).mockResolvedValue(referral("PENDING"));
    await referralService.syncForBookingState({ transactionId: "t1", booking: state });
    expect(referralRepository.voidForLostBooking).toHaveBeenCalledWith("r1", "t1");
    expect(vipEnrollmentService.recalculateTier).toHaveBeenCalledWith("ref1");
  });

  it.each(["PAID", "IN_WALLET", "VOIDED"])("leaves a %s reward alone when the booking is lost (nothing clawed back)", async (status) => {
    vi.mocked(referralRepository.findByTransactionId).mockResolvedValue(referral(status));
    await referralService.syncForBookingState({ transactionId: "t1", booking: { booking_status: "LOST" } });
    expect(referralRepository.voidForLostBooking).not.toHaveBeenCalled();
    expect(vipEnrollmentService.recalculateTier).not.toHaveBeenCalled();
  });

  it("does nothing when the deal has no referral", async () => {
    vi.mocked(referralRepository.findByTransactionId).mockResolvedValue(undefined as never);
    await referralService.syncForBookingState({ transactionId: "t1", booking: { booking_status: "LOST" } });
    expect(referralRepository.voidForLostBooking).not.toHaveBeenCalled();
  });

  it("re-opens a reward that was voided BECAUSE the booking was lost, with figures recalculated (also when the status went back to NULL)", async () => {
    vi.mocked(referralRepository.findByTransactionId).mockResolvedValue(referral("VOIDED"));
    vi.mocked(referralRepository.wasVoidedBecauseBookingLost).mockResolvedValue(true);
    await referralService.syncForBookingState({ transactionId: "t1", booking: { ...LIVE, booking_status: null } });
    expect(referralRepository.restoreAfterBookingLive).toHaveBeenCalledWith("r1", expect.objectContaining({
      commission: "1000", payoutAmount: "225.00", travelDate: "2027-03-01",
    }));
    expect(vipEnrollmentService.recalculateTier).toHaveBeenCalledWith("ref1");
  });

  it("never revives a reward without the lost-booking marker (an admin voided it by hand) or one with a wallet transaction", async () => {
    vi.mocked(referralRepository.findByTransactionId).mockResolvedValue(referral("VOIDED"));
    vi.mocked(referralRepository.wasVoidedBecauseBookingLost).mockResolvedValue(false);
    await referralService.syncForBookingState({ transactionId: "t1", booking: LIVE });
    expect(referralRepository.restoreAfterBookingLive).not.toHaveBeenCalled();
  });

  it.each(["PENDING", "IN_WALLET", "PAID"])("leaves a %s reward alone when the booking is live", async (status) => {
    vi.mocked(referralRepository.findByTransactionId).mockResolvedValue(referral(status));
    await referralService.syncForBookingState({ transactionId: "t1", booking: LIVE });
    expect(referralRepository.restoreAfterBookingLive).not.toHaveBeenCalled();
    expect(referralRepository.wasVoidedBecauseBookingLost).not.toHaveBeenCalled();
  });
});

describe("referralService.createReferral — payout math", () => {
  it("computes payout as 25% of commission net of the 10% Hays cut", async () => {
    vi.mocked(referralRepository.create).mockResolvedValue({ id: "r1" } as never);

    await referralService.createReferral({
      referrerClientId: "ref1",
      referredName: "Ada Lovelace",
      commission: "1000",
    });

    // 1000 − 10% = 900, then 25% = 225.00
    expect(vi.mocked(referralRepository.create).mock.calls[0][0]).toMatchObject({
      payoutAmount: "225.00",
      referralStatus: "PENDING",
    });
  });

  it("defaults payout to 0.00 when there is no commission", async () => {
    vi.mocked(referralRepository.create).mockResolvedValue({ id: "r1" } as never);

    await referralService.createReferral({ referrerClientId: "ref1", referredName: "Ada" });

    expect(vi.mocked(referralRepository.create).mock.calls[0][0]).toMatchObject({ payoutAmount: "0.00" });
  });

  it("applies a custom referrer rate to the payout", async () => {
    vi.mocked(referralRepository.create).mockResolvedValue({ id: "r1" } as never);

    await referralService.createReferral({
      referrerClientId: "ref1",
      referredName: "Ada",
      commission: "1000",
      commissionRate: 30,
    });

    // 1000 − 10% = 900, then 30% = 270.00; rate snapshotted
    expect(vi.mocked(referralRepository.create).mock.calls[0][0]).toMatchObject({
      payoutAmount: "270.00",
      commissionRate: "30",
    });
  });
});

describe("referralService.ensureReferralForBooking", () => {
  const client = {
    id: "c1",
    referredByClientId: "referrer1",
    firstName: "Ada",
    surename: "Lovelace",
    email: "ada@example.com",
    phoneNumber: "123",
  } as never;

  it("no-ops when the client has no referrer link", async () => {
    await referralService.ensureReferralForBooking({
      client: { id: "c1", referredByClientId: null } as never,
      booking: { travel_date: "2025-01-01", package_commission: "1000" },
      transactionId: "t1",
    });
    expect(referralRepository.create).not.toHaveBeenCalled();
  });

  it("no-ops (no duplicate) when a referral already exists for the transaction", async () => {
    vi.mocked(referralRepository.findByTransactionId).mockResolvedValue({ id: "existing" } as never);

    await referralService.ensureReferralForBooking({
      client,
      booking: { travel_date: "2025-01-01", package_commission: "1000" },
      transactionId: "t1",
    });

    expect(referralRepository.create).not.toHaveBeenCalled();
  });

  it("creates a referral using the referrer's own commission rate", async () => {
    vi.mocked(referralRepository.findByTransactionId).mockResolvedValue(undefined as never);
    vi.mocked(neonClientRepository.findById).mockResolvedValue({ id: "referrer1", referralCommissionRate: "30" } as never);
    vi.mocked(referralRepository.create).mockResolvedValue({ id: "r1" } as never);

    await referralService.ensureReferralForBooking({
      client,
      booking: { travel_date: "2025-06-01", package_commission: "1000" },
      transactionId: "t1",
    });

    expect(vi.mocked(referralRepository.create).mock.calls[0][0]).toMatchObject({
      referrerClientId: "referrer1",
      referredClientId: "c1",
      referredName: "Ada Lovelace",
      transactionId: "t1",
      commission: "1000",
      commissionRate: "30",
      payoutAmount: "270.00", // 1000 − 10% = 900 × 30%
    });
  });

  it("derives a payout trigger date (travel date − 56 days) when a travel date is given", async () => {
    vi.mocked(referralRepository.create).mockResolvedValue({ id: "r1" } as never);

    await referralService.createReferral({
      referrerClientId: "ref1",
      referredName: "Ada",
      travelDate: "2026-03-01",
    });

    const payload = vi.mocked(referralRepository.create).mock.calls[0][0] as { payoutTriggerDate?: string };
    expect(payload.payoutTriggerDate).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });
});

describe("referralService.updateStatus — guards & side effects", () => {
  it("refuses to change the status of a PAID referral", async () => {
    vi.mocked(referralRepository.findById).mockResolvedValue({ id: "r1", referralStatus: "PAID" } as never);

    await expect(referralService.updateStatus("r1", "VOIDED", TRUSTED)).rejects.toMatchObject({ statusCode: 400 });
    expect(referralRepository.updateStatus).not.toHaveBeenCalled();
  });

  it("credits the referrer's wallet when moved to IN_WALLET", async () => {
    vi.mocked(referralRepository.findById).mockResolvedValue({
      id: "r1",
      referralStatus: "PENDING",
      referrerClientId: "ref1",
      payoutAmount: "225.00",
    } as never);
    vi.mocked(referralRepository.updateStatus).mockResolvedValue({ id: "r1" } as never);

    await referralService.updateStatus("r1", "IN_WALLET", TRUSTED);

    expect(walletService.addReferralCredit).toHaveBeenCalledWith("ref1", "r1", "225.00");
  });
});

describe("referralService.syncCommissionByTransaction", () => {
  it("recomputes payout for a PENDING referral", async () => {
    vi.mocked(referralRepository.findByTransactionId).mockResolvedValue({
      id: "r1",
      referralStatus: "PENDING",
    } as never);

    await referralService.syncCommissionByTransaction("t1", "2000");

    // 2000 − 10% = 1800, then 25% = 450.00
    expect(referralRepository.update).toHaveBeenCalledWith("r1", {
      commission: "2000",
      payoutAmount: "450.00",
    });
  });

  it("does nothing once the referral has left PENDING", async () => {
    vi.mocked(referralRepository.findByTransactionId).mockResolvedValue({
      id: "r1",
      referralStatus: "IN_WALLET",
    } as never);

    await referralService.syncCommissionByTransaction("t1", "2000");

    expect(referralRepository.update).not.toHaveBeenCalled();
  });
});

describe("referralService.voidReferralsByTransaction", () => {
  it("voids a non-paid referral for the transaction", async () => {
    vi.mocked(referralRepository.findByTransactionId).mockResolvedValue({
      id: "r1",
      referralStatus: "PENDING",
      referrerClientId: "ref1",
    } as never);

    await referralService.voidReferralsByTransaction("t1");

    expect(referralRepository.voidByTransactionId).toHaveBeenCalledWith("t1");
  });

  it("leaves a PAID referral untouched", async () => {
    vi.mocked(referralRepository.findByTransactionId).mockResolvedValue({
      id: "r1",
      referralStatus: "PAID",
      referrerClientId: "ref1",
    } as never);

    await referralService.voidReferralsByTransaction("t1");

    expect(referralRepository.voidByTransactionId).not.toHaveBeenCalled();
  });
});

describe("referralService.deleteReferral", () => {
  it("refuses to delete a PAID referral", async () => {
    vi.mocked(referralRepository.findById).mockResolvedValue({ id: "r1", referralStatus: "PAID" } as never);

    await expect(referralService.deleteReferral("r1", TRUSTED)).rejects.toMatchObject({ statusCode: 400 });
    expect(referralRepository.delete).not.toHaveBeenCalled();
  });
});
