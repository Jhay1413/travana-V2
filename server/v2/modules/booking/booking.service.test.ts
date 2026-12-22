import { describe, it, expect, vi, beforeEach } from "vitest";
vi.mock("../../config/database", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../config/database")>()),
  // The booking save runs in one transaction; these unit tests have no database, so it just runs the work.
  withDbTransaction: async <T,>(fn: () => Promise<T>): Promise<T> => fn(),
  afterCommit: (fn: () => void) => fn(),
}));
vi.mock("../booking-checklist/booking-checklist-sync.service", () => ({
  bookingChecklistSync: { syncBooking: vi.fn().mockResolvedValue(0), syncClient: vi.fn().mockResolvedValue(0), syncMany: vi.fn().mockResolvedValue(0) },
  staffActor: vi.fn().mockResolvedValue({ type: "staff", id: "u1", name: "Staff" }),
}));

// --- Mock the entire layer below the service ---------------------------------
// The service's only job is business logic; every collaborator it reaches for
// (repositories + sibling services) is replaced with a spy so these tests run
// with no database and assert ONLY the service's own rules.
vi.mock("./booking.repository", () => ({
  bookingRepository: {
    // Stand-in for the one database transaction: runs the callback; a throw propagates (= rollback).
    runInTransaction: vi.fn(async (fn: () => Promise<unknown>) => fn()),
    bookingInScope: vi.fn(),
    transactionInScope: vi.fn(),
    bookingInScopeForWrite: vi.fn(),
    transactionInScopeForWrite: vi.fn(),
    findChildBookingId: vi.fn(),
    removeFlight: vi.fn(),
    removeAccommodation: vi.fn(),
    findById: vi.fn(),
    findByTransactionId: vi.fn(),
    findWithDetails: vi.fn(),
    getServiceCommission: vi.fn(),
    getExtrasTotal: vi.fn(),
    findAllWithImages: vi.fn(),
    create: vi.fn(),
    update: vi.fn(),
    remove: vi.fn(),
    countByClientId: vi.fn(),
    addFlight: vi.fn(),
    addAccommodation: vi.fn(),
    addTransfer: vi.fn(),
    addCarHire: vi.fn(),
    addAttractionTicket: vi.fn(),
    addLoungePass: vi.fn(),
    addAirportParking: vi.fn(),
    addCruise: vi.fn(),
    addCruiseItemExtra: vi.fn(),
    addCruiseItinerary: vi.fn(),
    addImages: vi.fn(),
    upsertFlightByType: vi.fn(),
    upsertPrimaryAccommodation: vi.fn(),
    deleteFlightsByType: vi.fn(),
    deletePrimaryAccommodation: vi.fn(),
    upsertCruise: vi.fn(),
    replaceTransfers: vi.fn(),
    replaceCarHires: vi.fn(),
    replaceAttractionTickets: vi.fn(),
    replaceLoungePasses: vi.fn(),
    replaceAirportParkings: vi.fn(),
    replaceExtraAccommodations: vi.fn(),
    findTourOperatorIds: vi.fn(),
  },
}));
// The REAL link service runs; only its repository is faked.
vi.mock("../tour-operator/org-tour-operator.repository", () => ({
  orgTourOperatorRepository: { findLinkedOperatorIds: vi.fn() },
}));
vi.mock("../quote/quote.repository", () => ({
  newQuoteRepository: {
    findById: vi.fn(),
    findWithDetails: vi.fn(),
    update: vi.fn(),
    replaceChildPassengers: vi.fn(),
    moveQuoteToNewDeal: vi.fn(),
  },
}));
vi.mock("../quote/quote-image.repository", () => ({
  quoteImageRepository: { getByQuoteId: vi.fn() },
}));
vi.mock("../transaction/transaction.repository", () => ({
  transactionRepository: { findById: vi.fn(), update: vi.fn() },
}));
vi.mock("../neon-client/neon-client.repository", () => ({
  neonClientRepository: { update: vi.fn(), findById: vi.fn() },
}));
vi.mock("../../../services/vipEnrollment.service", () => ({ vipEnrollmentService: { enrollClient: vi.fn() } }));
vi.mock("../referral/referral.service", () => ({
  referralService: {
    createReferral: vi.fn(),
    ensureReferralForBooking: vi.fn(),
    syncCommissionByTransaction: vi.fn(),
    syncTravelDateByTransaction: vi.fn(),
    voidReferralsByTransaction: vi.fn(),
    syncForBookingState: vi.fn(),
  },
}));
vi.mock("../tag/tag.service", () => ({ tagService: {} }));
vi.mock("../task/task.service", () => ({ taskService: { completeByEntity: vi.fn() } }));
vi.mock("../wallet/wallet.service", () => ({
  walletService: { applyBookingCredit: vi.fn(), adjustBookingCredit: vi.fn() },
}));
vi.mock("../sms/sms.service", () => ({ fireAutoTriggerForClient: vi.fn() }));
vi.mock("../../settings/catalogue-history/catalogue-history.record", () => ({ recordCatalogueCreates: vi.fn() }));
vi.mock("../quote/quote-price-per-person.service", () => ({ refreshBookingPricePerPerson: vi.fn(), refreshQuotePricePerPerson: vi.fn() }));

import { bookingService } from "./booking.service";
import { bookingRepository } from "./booking.repository";
import { newQuoteRepository } from "../quote/quote.repository";
import { quoteImageRepository } from "../quote/quote-image.repository";
import { transactionRepository } from "../transaction/transaction.repository";
import { activityLogService } from "../activity-log/activity-log.service";
import { neonClientRepository } from "../neon-client/neon-client.repository";
import { referralService } from "../referral/referral.service";
import { walletService } from "../wallet/wallet.service";
import { orgTourOperatorRepository } from "../tour-operator/org-tour-operator.repository";
import { AppError } from "../../utils/error-handler";
import { fireAutoTriggerForClient } from "../sms/sms.service";
import { bookingChecklistSync } from "../booking-checklist/booking-checklist-sync.service";
import { refreshBookingPricePerPerson } from "../quote/quote-price-per-person.service";

// A "trusted" scope (orgId: null) short-circuits the in-scope assertions, so
// these tests exercise business logic without also wiring up scope checks.
const TRUSTED = { orgId: null } as const;

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(bookingRepository.getServiceCommission).mockResolvedValue(0 as never);
  vi.mocked(bookingRepository.getExtrasTotal).mockResolvedValue(0 as never);
});

describe("bookingService.getBookingWithDetails — price math", () => {
  it("S10: can_edit is false for a social media manager, and follows the write scope for others", async () => {
    vi.mocked(bookingRepository.findWithDetails).mockResolvedValue({ id: "b1", sales_price: "1", adult: 1, child: 0 } as never);
    vi.mocked(bookingRepository.bookingInScope).mockResolvedValue(true as never);
    vi.mocked(bookingRepository.bookingInScopeForWrite).mockResolvedValue(true as never);
    const smm = { orgId: "o1", orgRole: "social_media_manager", orgRoles: ["social_media_manager"], userId: "s1", branchId: null } as never;
    const agent = { orgId: "o1", orgRole: "agent", orgRoles: ["agent"], userId: "a1", branchId: "b1" } as never;

    expect((await bookingService.getBookingWithDetails("b1", smm)).can_edit).toBe(false);
    expect((await bookingService.getBookingWithDetails("b1", agent)).can_edit).toBe(true);
    vi.mocked(bookingRepository.bookingInScopeForWrite).mockResolvedValue(false as never);
    expect((await bookingService.getBookingWithDetails("b1", agent)).can_edit).toBe(false);
  });

  it("adds the line-item service_commission from the repository", async () => {
    vi.mocked(bookingRepository.findWithDetails).mockResolvedValue({ id: "b1", sales_price: "100", adult: 1, child: 0 } as never);
    vi.mocked(bookingRepository.getServiceCommission).mockResolvedValue(31.25 as never);

    const result = await bookingService.getBookingWithDetails("b1", TRUSTED);

    expect(bookingRepository.getServiceCommission).toHaveBeenCalledWith("b1");
    expect(result.service_commission).toBe(31.25);
  });

  it("adds the not-included extras total to total_price and exposes it as extras_total", async () => {
    vi.mocked(bookingRepository.findWithDetails).mockResolvedValue({ id: "b1", sales_price: "1000", discounts: "100", service_charge: "20", adult: 1, child: 0 } as never);
    vi.mocked(bookingRepository.getExtrasTotal).mockResolvedValue(150 as never);

    const result = await bookingService.getBookingWithDetails("b1", TRUSTED);

    expect(bookingRepository.getExtrasTotal).toHaveBeenCalledWith("b1");
    expect(result.extras_total).toBe(150);
    expect(result.total_price).toBe("1070.00");
  });

  it("computes total_price as sales − discount + service charge", async () => {
    vi.mocked(bookingRepository.findWithDetails).mockResolvedValue({
      id: "b1",
      sales_price: "1000",
      discounts: "100",
      service_charge: "50",
      adult: 2,
      child: 0,
    } as never);

    const result = await bookingService.getBookingWithDetails("b1", TRUSTED);

    // 1000 − 100 + 50 = 950
    expect(result.total_price).toBe("950.00");
  });

  it("splits price_per_person across adults + children", async () => {
    vi.mocked(bookingRepository.findWithDetails).mockResolvedValue({
      id: "b1",
      sales_price: "1200",
      discounts: "0",
      service_charge: "0",
      adult: 2,
      child: 1,
    } as never);

    const result = await bookingService.getBookingWithDetails("b1", TRUSTED);

    // 1200 / (2 + 1) = 400.00
    expect(result.price_per_person).toBe("400.00");
  });

  it("returns 0.00 per person when there are no passengers (no divide-by-zero)", async () => {
    vi.mocked(bookingRepository.findWithDetails).mockResolvedValue({
      id: "b1",
      sales_price: "1200",
      discounts: "0",
      service_charge: "0",
      adult: 0,
      child: 0,
    } as never);

    const result = await bookingService.getBookingWithDetails("b1", TRUSTED);

    expect(result.price_per_person).toBe("0.00");
  });

  it("throws a 404 AppError when the booking does not exist", async () => {
    vi.mocked(bookingRepository.findWithDetails).mockResolvedValue(undefined as never);

    await expect(bookingService.getBookingWithDetails("missing", TRUSTED)).rejects.toMatchObject({
      constructor: AppError,
      statusCode: 404,
    });
  });
});

describe("bookingService.createBooking — guard rules", () => {
  const newBooking = { transaction_id: "t1", sales_price: "500", adult: 1, child: 0 } as never;

  it("throws 404 when the transaction does not exist", async () => {
    vi.mocked(transactionRepository.findById).mockResolvedValue(undefined as never);

    await expect(bookingService.createBooking(newBooking, TRUSTED)).rejects.toMatchObject({
      statusCode: 404,
    });
    expect(bookingRepository.create).not.toHaveBeenCalled();
  });

  it("throws 400 when the transaction already has a booking", async () => {
    vi.mocked(transactionRepository.findById).mockResolvedValue({ id: "t1", org_id: null, client_id: null } as never);
    vi.mocked(bookingRepository.findByTransactionId).mockResolvedValue({ id: "existing" } as never);

    await expect(bookingService.createBooking(newBooking, TRUSTED)).rejects.toMatchObject({
      statusCode: 400,
    });
    expect(bookingRepository.create).not.toHaveBeenCalled();
  });

  it("creates the booking and stamps a computed price_per_person when valid", async () => {
    vi.mocked(transactionRepository.findById).mockResolvedValue({ id: "t1", org_id: null, client_id: null } as never);
    vi.mocked(bookingRepository.findByTransactionId).mockResolvedValue(undefined as never);
    vi.mocked(bookingRepository.create).mockResolvedValue({ id: "b1" } as never);

    await bookingService.createBooking(
      { transaction_id: "t1", sales_price: "600", adult: 2, child: 0 } as never,
      TRUSTED,
    );

    expect(bookingRepository.create).toHaveBeenCalledOnce();
    // 600 / 2 = 300.00 derived by the service, not taken from the caller
    expect(vi.mocked(bookingRepository.create).mock.calls[0][0]).toMatchObject({
      price_per_person: "300.00",
    });
    // The new booking starts its checklist from what the client already has saved.
    expect(bookingChecklistSync.syncBooking).toHaveBeenCalledWith("b1");
  });
});

describe("bookingService.createBooking — HAYS ref", () => {
  beforeEach(() => {
    vi.mocked(transactionRepository.findById).mockResolvedValue({ id: "t1", org_id: null, client_id: null } as never);
    vi.mocked(bookingRepository.findByTransactionId).mockResolvedValue(undefined as never);
    vi.mocked(bookingRepository.create).mockResolvedValue({ id: "b1" } as never);
  });

  it("normalises a non-empty HAYS ref", async () => {
    await bookingService.createBooking({ transaction_id: "t1", hays_ref: "hay12345678" } as never, TRUSTED);
    expect(vi.mocked(bookingRepository.create).mock.calls[0][0]).toMatchObject({ hays_ref: "HAY-12345678" });
  });

  it("rejects a malformed HAYS ref with 400", async () => {
    await expect(bookingService.createBooking({ transaction_id: "t1", hays_ref: "HAY12" } as never, TRUSTED)).rejects.toMatchObject({ statusCode: 400 });
    expect(bookingRepository.create).not.toHaveBeenCalled();
  });

  it("allows an empty HAYS ref", async () => {
    await bookingService.createBooking({ transaction_id: "t1", hays_ref: "" } as never, TRUSTED);
    expect(bookingRepository.create).toHaveBeenCalledOnce();
  });
});

describe("bookingService.convertQuoteToBooking", () => {
  // Minimal valid setup: quote + transaction exist, no existing booking, no
  // relations and no client. Individual tests override what they care about.
  function happyPath() {
    vi.mocked(newQuoteRepository.findById).mockResolvedValue({
      id: "q1",
      transaction_id: "t1",
      sales_price: "900",
      adult: 3,
      child: 0,
      discounts: "0",
      service_charge: "0",
    } as never);
    vi.mocked(transactionRepository.findById).mockResolvedValue({ id: "t1", org_id: null, client_id: null } as never);
    vi.mocked(bookingRepository.findByTransactionId).mockResolvedValue(undefined as never);
    vi.mocked(bookingRepository.create).mockResolvedValue({ id: "b1", travel_date: null, package_commission: null } as never);
    vi.mocked(newQuoteRepository.findWithDetails).mockResolvedValue({ flights: [], accommodations: [], passengers: [] } as never);
    vi.mocked(quoteImageRepository.getByQuoteId).mockResolvedValue([] as never);
  }

  it("throws 404 when the quote does not exist", async () => {
    vi.mocked(newQuoteRepository.findById).mockResolvedValue(undefined as never);

    await expect(bookingService.convertQuoteToBooking("q1", "HAY-1234567", "S1", TRUSTED)).rejects.toMatchObject({
      statusCode: 404,
    });
    expect(bookingRepository.create).not.toHaveBeenCalled();
  });

  const EXISTING = { id: "existing", hays_ref: "HAY-7654321", supplier_ref: "OLD", booking_status: "LOST", is_active: true };

  it("answers 409 DEAL_ALREADY_BOOKED with the existing booking's reference when the deal already has a booking and nothing was confirmed", async () => {
    happyPath();
    vi.mocked(bookingRepository.findByTransactionId).mockResolvedValue(EXISTING as never);

    await expect(bookingService.convertQuoteToBooking("q1", "HAY-1234567", "S1", TRUSTED)).rejects.toMatchObject({
      statusCode: 409,
      code: "DEAL_ALREADY_BOOKED",
      details: { existingBooking: { id: "existing", haysRef: "HAY-7654321", status: "LOST", isActive: true } },
    });
    expect(newQuoteRepository.moveQuoteToNewDeal).not.toHaveBeenCalled();
    expect(bookingRepository.create).not.toHaveBeenCalled();
  });

  it("a cancelled (not active) existing booking needs the confirmation too", async () => {
    happyPath();
    vi.mocked(bookingRepository.findByTransactionId).mockResolvedValue({ ...EXISTING, booking_status: null, is_active: false } as never);
    await expect(bookingService.convertQuoteToBooking("q1", "HAY-1234567", "S1", TRUSTED)).rejects.toMatchObject({ statusCode: 409 });
  });

  it("with confirmSeparateDeal the quote moves to a NEW deal and is converted there; the original deal is not touched", async () => {
    happyPath();
    vi.mocked(bookingRepository.findByTransactionId).mockResolvedValue(EXISTING as never);
    vi.mocked(newQuoteRepository.moveQuoteToNewDeal).mockResolvedValue({ ok: true, transactionId: "t2", fromTransactionId: "t1" });
    vi.mocked(transactionRepository.findById).mockImplementation(async (id: string) => ({ id, org_id: null, client_id: null }) as never);

    const result = await bookingService.convertQuoteToBooking("q1", "HAY-1234567", "S1", TRUSTED, { confirmSeparateDeal: true });

    expect(newQuoteRepository.moveQuoteToNewDeal).toHaveBeenCalledWith("q1", { fromTransactionId: "t1", userId: null, name: null });
    // The move and the booking write run inside the one transaction wrapper.
    expect(bookingRepository.runInTransaction).toHaveBeenCalledOnce();
    expect(vi.mocked(bookingRepository.create).mock.calls[0][0]).toMatchObject({ transaction_id: "t2", booking_status: "BOOKED" });
    expect(transactionRepository.update).toHaveBeenCalledWith("t2", { status: "on_booking", is_active: true });
    // Nothing is written to the original deal (t1) or its booking.
    expect(vi.mocked(transactionRepository.update).mock.calls.every((c) => c[0] !== "t1")).toBe(true);
    expect(bookingRepository.update).not.toHaveBeenCalledWith("existing", expect.anything());
    expect(result).toMatchObject({ id: "b1" });
  });

  it("refuses outright (409 QUOTE_ALREADY_CONVERTED, no confirm option) when this very quote is the one already converted", async () => {
    happyPath();
    vi.mocked(bookingRepository.findByTransactionId).mockResolvedValue({ ...EXISTING, quote_id: "q1" } as never);

    for (const options of [{}, { confirmSeparateDeal: true }]) {
      await expect(bookingService.convertQuoteToBooking("q1", "HAY-1234567", "S1", TRUSTED, options)).rejects.toMatchObject({
        statusCode: 409,
        code: "QUOTE_ALREADY_CONVERTED",
        details: { existingBooking: { id: "existing", haysRef: "HAY-7654321" } },
      });
    }
    expect(newQuoteRepository.moveQuoteToNewDeal).not.toHaveBeenCalled();
    expect(bookingRepository.create).not.toHaveBeenCalled();
  });

  it.each(["QUOTE_MOVED", "DEAL_BOOKING_CHANGED", "QUOTE_ALREADY_CONVERTED"] as const)(
    "a failed re-check under the quote lock (%s) is a 409 and nothing is booked",
    async (code) => {
      happyPath();
      vi.mocked(bookingRepository.findByTransactionId).mockResolvedValue(EXISTING as never);
      vi.mocked(newQuoteRepository.moveQuoteToNewDeal).mockResolvedValue({ ok: false, code });

      await expect(bookingService.convertQuoteToBooking("q1", "HAY-1234567", "S1", TRUSTED, { confirmSeparateDeal: true })).rejects.toMatchObject({
        statusCode: 409,
        code,
      });
      expect(bookingRepository.create).not.toHaveBeenCalled();
      expect(transactionRepository.update).not.toHaveBeenCalled();
    },
  );

  it("a failure while writing the booking after the move propagates out of the transaction wrapper (so the move rolls back too)", async () => {
    happyPath();
    vi.mocked(bookingRepository.findByTransactionId).mockResolvedValue(EXISTING as never);
    vi.mocked(newQuoteRepository.moveQuoteToNewDeal).mockResolvedValue({ ok: true, transactionId: "t2", fromTransactionId: "t1" });
    vi.mocked(bookingRepository.create).mockRejectedValue(new Error("insert failed"));

    await expect(bookingService.convertQuoteToBooking("q1", "HAY-1234567", "S1", TRUSTED, { confirmSeparateDeal: true })).rejects.toThrow("insert failed");
    expect(transactionRepository.update).not.toHaveBeenCalled();
  });

  it("a deal with no booking converts as before and never moves the quote, even if the flag is sent", async () => {
    happyPath();
    await bookingService.convertQuoteToBooking("q1", "HAY-1234567", "S1", TRUSTED, { confirmSeparateDeal: true });
    expect(newQuoteRepository.moveQuoteToNewDeal).not.toHaveBeenCalled();
    expect(vi.mocked(bookingRepository.create).mock.calls[0][0]).toMatchObject({ transaction_id: "t1" });
  });

  it("creates the booking, marks the quote WON and the transaction on_booking", async () => {
    happyPath();

    const result = await bookingService.convertQuoteToBooking("q1", "HAY-1234567", "S1", TRUSTED);

    expect(bookingRepository.create).toHaveBeenCalledOnce();
    // refs from args + price_per_person derived from the quote (900 / 3 = 300.00)
    expect(vi.mocked(bookingRepository.create).mock.calls[0][0]).toMatchObject({
      hays_ref: "HAY-1234567",
      supplier_ref: "S1",
      booking_status: "BOOKED",
      price_per_person: "300.00",
    });
    // booking is stamped with the converted quote id (no WON status on quotes)
    expect(bookingRepository.update).toHaveBeenCalledWith(expect.any(String), { quote_id: "q1" });
    // Root cause R1: a quote lost earlier may have deactivated the deal; the booking re-activates it in the same update.
    expect(transactionRepository.update).toHaveBeenCalledWith("t1", { status: "on_booking", is_active: true });
    expect(result).toMatchObject({ id: "b1", client_id: null });
  });

  it("recomputes the booking per person after the extras are copied (extras not in the package count)", async () => {
    happyPath();
    await bookingService.convertQuoteToBooking("q1", "HAY-1234567", "S1", TRUSTED);
    expect(refreshBookingPricePerPerson).toHaveBeenCalledWith("b1");
    const refreshOrder = vi.mocked(refreshBookingPricePerPerson).mock.invocationCallOrder[0];
    const createOrder = vi.mocked(bookingRepository.create).mock.invocationCallOrder[0];
    expect(refreshOrder).toBeGreaterThan(createOrder);
  });

  it("normalises the HAYS ref before saving", async () => {
    happyPath();
    await bookingService.convertQuoteToBooking("q1", " hay1234567 ", "S1", TRUSTED);
    expect(vi.mocked(bookingRepository.create).mock.calls[0][0]).toMatchObject({ hays_ref: "HAY-1234567" });
  });

  it("rejects a malformed HAYS ref with 400 before touching the quote", async () => {
    await expect(bookingService.convertQuoteToBooking("q1", "HAY105391", "S1", TRUSTED)).rejects.toMatchObject({ statusCode: 400 });
    expect(bookingRepository.create).not.toHaveBeenCalled();
  });

  it("carries the primary accommodation star_rating across to the booking", async () => {
    happyPath();
    vi.mocked(newQuoteRepository.findWithDetails).mockResolvedValue({
      flights: [],
      accommodations: [{ is_primary: true, accomodation_id: "a1", star_rating: 4 }],
      passengers: [],
    } as never);

    await bookingService.convertQuoteToBooking("q1", "HAY-1234567", "S1", TRUSTED);

    expect(vi.mocked(bookingRepository.addAccommodation).mock.calls[0][0]).toMatchObject({ booking_id: "b1", is_primary: true, star_rating: 4 });
  });

  it("copies quote relations (e.g. flights) onto the new booking", async () => {
    happyPath();
    vi.mocked(newQuoteRepository.findWithDetails).mockResolvedValue({
      flights: [{ flight_number: "BA123", flight_type: "outbound" }],
      accommodations: [],
      passengers: [],
    } as never);

    await bookingService.convertQuoteToBooking("q1", "HAY-1234567", "S1", TRUSTED);

    expect(bookingRepository.addFlight).toHaveBeenCalledOnce();
    expect(vi.mocked(bookingRepository.addFlight).mock.calls[0][0]).toMatchObject({
      booking_id: "b1",
      flight_number: "BA123",
    });
  });

  it("badges the client VIP once they reach 3 bookings", async () => {
    happyPath();
    vi.mocked(transactionRepository.findById).mockResolvedValue({ id: "t1", org_id: null, client_id: "c1" } as never);
    vi.mocked(bookingRepository.countByClientId).mockResolvedValue(3 as never);
    vi.mocked(neonClientRepository.findById).mockResolvedValue({ id: "c1", referredByClientId: null } as never);

    await bookingService.convertQuoteToBooking("q1", "HAY-1234567", "S1", TRUSTED);

    expect(neonClientRepository.update).toHaveBeenCalledWith("c1", { badge: "VIP Client" });
  });

  it("does NOT badge the client below 3 bookings", async () => {
    happyPath();
    vi.mocked(transactionRepository.findById).mockResolvedValue({ id: "t1", org_id: null, client_id: "c1" } as never);
    vi.mocked(bookingRepository.countByClientId).mockResolvedValue(2 as never);
    vi.mocked(neonClientRepository.findById).mockResolvedValue({ id: "c1", referredByClientId: null } as never);

    await bookingService.convertQuoteToBooking("q1", "HAY-1234567", "S1", TRUSTED);

    expect(neonClientRepository.update).not.toHaveBeenCalled();
  });

  it("delegates referral recording to ensureReferralForBooking on conversion", async () => {
    happyPath();
    vi.mocked(transactionRepository.findById).mockResolvedValue({ id: "t1", org_id: null, client_id: "c1" } as never);
    vi.mocked(bookingRepository.countByClientId).mockResolvedValue(1 as never);
    vi.mocked(neonClientRepository.findById).mockResolvedValue({
      id: "c1",
      referredByClientId: "referrer1",
      firstName: "Ada",
      surename: "Lovelace",
      email: "ada@example.com",
      phoneNumber: "123",
    } as never);

    await bookingService.convertQuoteToBooking("q1", "HAY-1234567", "S1", TRUSTED);

    expect(referralService.ensureReferralForBooking).toHaveBeenCalledOnce();
    const arg = vi.mocked(referralService.ensureReferralForBooking).mock.calls[0][0] as any;
    expect(arg.client).toMatchObject({ id: "c1", referredByClientId: "referrer1" });
    expect(arg.transactionId).toBeDefined();
  });
});

describe("bookingService.updateBooking — references", () => {
  beforeEach(() => {
    vi.mocked(bookingRepository.update).mockResolvedValue({ id: "b1" } as never);
  });

  it("trims the references and normalises a new HAYS ref before saving", async () => {
    vi.mocked(bookingRepository.findById).mockResolvedValue({ id: "b1", hays_ref: "HAY105391" } as never);
    await bookingService.updateBooking("b1", { hays_ref: "  hay1234567 ", supplier_ref: " TUI 1 " } as never, TRUSTED);
    expect(vi.mocked(bookingRepository.update).mock.calls[0][1]).toMatchObject({ hays_ref: "HAY-1234567", supplier_ref: "TUI 1" });
  });

  it("lets an unchanged legacy-format HAYS ref through (the edit form resends it)", async () => {
    vi.mocked(bookingRepository.findById).mockResolvedValue({ id: "b1", hays_ref: "HAY105391" } as never);
    await bookingService.updateBooking("b1", { hays_ref: " HAY105391 ", supplier_ref: "TUI 1" } as never, TRUSTED);
    expect(vi.mocked(bookingRepository.update).mock.calls[0][1]).toMatchObject({ hays_ref: "HAY105391" });
  });

  it("rejects a changed HAYS ref that is not in the HAY- format with 400", async () => {
    vi.mocked(bookingRepository.findById).mockResolvedValue({ id: "b1", hays_ref: "HAY105391" } as never);
    await expect(bookingService.updateBooking("b1", { hays_ref: "HAY105392" } as never, TRUSTED)).rejects.toMatchObject({ statusCode: 400 });
    expect(bookingRepository.update).not.toHaveBeenCalled();
  });

  it("rejects an empty or whitespace reference with 400 and never writes", async () => {
    await expect(bookingService.updateBooking("b1", { hays_ref: "   " } as never, TRUSTED)).rejects.toMatchObject({ statusCode: 400 });
    await expect(bookingService.updateBooking("b1", { supplier_ref: "" } as never, TRUSTED)).rejects.toMatchObject({ statusCode: 400 });
    expect(bookingRepository.update).not.toHaveBeenCalled();
  });

  it("rejects a null reference with 400", async () => {
    await expect(bookingService.updateBooking("b1", { hays_ref: null } as never, TRUSTED)).rejects.toMatchObject({ statusCode: 400 });
    expect(bookingRepository.update).not.toHaveBeenCalled();
  });

  it("leaves the references alone when the keys are absent", async () => {
    await bookingService.updateBooking("b1", { title: "x" } as never, TRUSTED);
    expect(vi.mocked(bookingRepository.update).mock.calls[0][1]).not.toHaveProperty("hays_ref");
  });
});

describe("bookingService.updateBooking - the referral reward follows the booking's state on every save", () => {
  beforeEach(() => {
    vi.mocked(bookingRepository.update).mockResolvedValue({ id: "b1", transaction_id: "t1", booking_status: "LOST", is_active: true } as never);
    vi.mocked(bookingRepository.findWithDetails).mockResolvedValue({ id: "b1" } as never);
  });

  it("syncs the referral with the saved booking, including an edit that does not touch the status", async () => {
    await bookingService.updateBooking("b1", { title: "x" } as never, TRUSTED);
    expect(referralService.syncForBookingState).toHaveBeenCalledWith({
      transactionId: "t1",
      booking: expect.objectContaining({ booking_status: "LOST" }),
    });
  });

  it("a failed referral step is logged and never fails the booking save (the next save retries)", async () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => undefined);
    vi.mocked(referralService.syncForBookingState).mockRejectedValueOnce(new Error("referral down"));
    await expect(bookingService.updateBooking("b1", { booking_status: "LOST" } as never, TRUSTED)).resolves.toBeDefined();
    expect(spy).toHaveBeenCalled();
    spy.mockRestore();
  });
});

describe("bookingService.updateBooking", () => {
  it("recomputes price_per_person when a price input changes", async () => {
    vi.mocked(bookingRepository.findById).mockResolvedValue({
      id: "b1",
      sales_price: "900",
      adult: 2,
      child: 0,
      discounts: "0",
      service_charge: "0",
      wallet_credit: "0",
    } as never);
    vi.mocked(bookingRepository.update).mockResolvedValue({ id: "b1", transaction_id: "t1" } as never);
    vi.mocked(bookingRepository.findWithDetails).mockResolvedValue({ id: "b1" } as never);

    await bookingService.updateBooking("b1", { sales_price: "1000" } as never, TRUSTED);

    // 1000 / 2 = 500.00, recomputed from the merged current + new values
    expect(vi.mocked(bookingRepository.update).mock.calls[0][1]).toMatchObject({
      sales_price: "1000",
      price_per_person: "500.00",
    });
  });

  it("does NOT recompute price (or read current booking) when only a non-price field changes", async () => {
    vi.mocked(bookingRepository.update).mockResolvedValue({ id: "b1", transaction_id: "t1" } as never);
    vi.mocked(bookingRepository.findWithDetails).mockResolvedValue({ id: "b1" } as never);

    await bookingService.updateBooking("b1", { title: "New title" } as never, TRUSTED);

    expect(bookingRepository.findById).not.toHaveBeenCalled();
    expect(vi.mocked(bookingRepository.update).mock.calls[0][1]).not.toHaveProperty("price_per_person");
  });

  it("adjusts wallet credit when the wallet_credit amount changes", async () => {
    vi.mocked(bookingRepository.findById).mockResolvedValue({
      id: "b1",
      sales_price: "900",
      adult: 2,
      child: 0,
      discounts: "0",
      service_charge: "0",
      wallet_credit: "0",
    } as never);
    vi.mocked(bookingRepository.update).mockResolvedValue({ id: "b1", transaction_id: "t1" } as never);
    vi.mocked(bookingRepository.findWithDetails).mockResolvedValue({ id: "b1" } as never);
    vi.mocked(transactionRepository.findById).mockResolvedValue({ id: "t1", client_id: "c1" } as never);

    await bookingService.updateBooking("b1", { wallet_credit: "50" } as never, TRUSTED);

    expect(walletService.adjustBookingCredit).toHaveBeenCalledWith("c1", "b1", 50);
  });

  it("syncs commission to referrals when package_commission changes", async () => {
    vi.mocked(bookingRepository.update).mockResolvedValue({ id: "b1", transaction_id: "t1" } as never);
    vi.mocked(bookingRepository.findWithDetails).mockResolvedValue({ id: "b1" } as never);

    await bookingService.updateBooking("b1", { package_commission: "120" } as never, TRUSTED);

    expect(referralService.syncCommissionByTransaction).toHaveBeenCalledWith("t1", "120");
  });

  it("changes booking_status without recomputing price", async () => {
    vi.mocked(bookingRepository.update).mockResolvedValue({ id: "b1", transaction_id: "t1" } as never);
    vi.mocked(bookingRepository.findWithDetails).mockResolvedValue({ id: "b1" } as never);

    await bookingService.updateBooking("b1", { booking_status: "CANCELLED" } as never, TRUSTED);

    // findById is now read once for the previous status (referral follow-up), still no price recompute
    const updateArg = vi.mocked(bookingRepository.update).mock.calls[0][1];
    expect(updateArg).toMatchObject({ booking_status: "CANCELLED" });
    expect(updateArg).not.toHaveProperty("price_per_person");
  });
});

describe("bookingService — scope enforcement", () => {
  // A real (non-trusted) org-scoped caller.
  const ORG_SCOPE = { orgId: "o1", orgRole: "agent" } as never;

  it("returns 404 when the booking is outside the caller's org", async () => {
    vi.mocked(bookingRepository.bookingInScope).mockResolvedValue(false as never);

    await expect(bookingService.getBookingById("b1", ORG_SCOPE)).rejects.toMatchObject({ statusCode: 404 });
    expect(bookingRepository.findById).not.toHaveBeenCalled();
  });

  it("reads the booking when it is in the caller's org", async () => {
    vi.mocked(bookingRepository.bookingInScope).mockResolvedValue(true as never);
    vi.mocked(bookingRepository.findById).mockResolvedValue({ id: "b1" } as never);

    await expect(bookingService.getBookingById("b1", ORG_SCOPE)).resolves.toMatchObject({ id: "b1" });
  });

  it("bypasses the scope check for a platform_admin", async () => {
    vi.mocked(bookingRepository.findById).mockResolvedValue({ id: "b1" } as never);

    await bookingService.getBookingById("b1", { orgId: "o1", orgRole: "platform_admin" } as never);

    expect(bookingRepository.bookingInScope).not.toHaveBeenCalled();
    expect(bookingRepository.findById).toHaveBeenCalledWith("b1");
  });
});

describe("bookingService.deleteBooking", () => {
  it("voids referrals for the transaction before removing the booking", async () => {
    vi.mocked(bookingRepository.findById).mockResolvedValue({ id: "b1", transaction_id: "t1" } as never);

    await bookingService.deleteBooking("b1", TRUSTED);

    expect(referralService.voidReferralsByTransaction).toHaveBeenCalledWith("t1");
    expect(bookingRepository.remove).toHaveBeenCalledWith("b1");
  });

  it("removes the booking even when it has no transaction (nothing to void)", async () => {
    vi.mocked(bookingRepository.findById).mockResolvedValue({ id: "b1", transaction_id: null } as never);

    await bookingService.deleteBooking("b1", TRUSTED);

    expect(referralService.voidReferralsByTransaction).not.toHaveBeenCalled();
    expect(bookingRepository.remove).toHaveBeenCalledWith("b1");
  });
});

describe("bookingService - operator must be in the org's list", () => {
  const ORG = { orgId: "o1", orgRole: "org_admin" } as never;
  const OP_A = "11111111-1111-4111-8111-111111111111";
  const OP_B = "22222222-2222-4222-8222-222222222222";
  const linked = vi.mocked(orgTourOperatorRepository.findLinkedOperatorIds);

  beforeEach(() => {
    linked.mockReset();
    linked.mockImplementation(async (_org, ids) => ids.filter((id) => id === OP_A));
    vi.mocked(bookingRepository.transactionInScope).mockResolvedValue(true as never);
    vi.mocked(bookingRepository.bookingInScope).mockResolvedValue(true as never);
    vi.mocked(bookingRepository.transactionInScopeForWrite).mockResolvedValue(true as never);
    vi.mocked(bookingRepository.bookingInScopeForWrite).mockResolvedValue(true as never);
    vi.mocked(bookingRepository.update).mockResolvedValue({ id: "b1" } as never);
    vi.mocked(bookingRepository.findTourOperatorIds).mockResolvedValue([]);
  });

  it("createBooking rejects an unlinked line-item operator before writing", async () => {
    await expect(
      bookingService.createBooking({ transaction_id: "t1", main_tour_operator_id: OP_A, flights: [{ tour_operator_id: OP_B }] } as never, ORG),
    ).rejects.toMatchObject({ statusCode: 400, message: "Tour operator is not in your list" });
    expect(linked).toHaveBeenCalledWith("o1", [OP_A, OP_B]);
    expect(bookingRepository.create).not.toHaveBeenCalled();
  });

  it("updateBooking exempts operators already on the booking but rejects a new unlinked one", async () => {
    vi.mocked(bookingRepository.findTourOperatorIds).mockResolvedValue([OP_B]);
    await bookingService.updateBooking("b1", { main_tour_operator_id: OP_B } as never, ORG);
    expect(bookingRepository.findTourOperatorIds).toHaveBeenCalledWith("b1");
    expect(linked).not.toHaveBeenCalled();
    vi.mocked(bookingRepository.findTourOperatorIds).mockResolvedValue([]);
    await expect(bookingService.updateBooking("b1", { main_tour_operator_id: OP_B } as never, ORG)).rejects.toMatchObject({ statusCode: 400 });
  });

  it("updateBooking does no operator lookup when none is sent, and trusted calls are not checked", async () => {
    await bookingService.updateBooking("b1", { title: "x" } as never, ORG);
    await bookingService.updateBooking("b1", { main_tour_operator_id: OP_B } as never, TRUSTED);
    expect(bookingRepository.findTourOperatorIds).not.toHaveBeenCalled();
    expect(linked).not.toHaveBeenCalled();
  });

  it("convertQuoteToBooking is exempt (it copies the quote's operators)", async () => {
    vi.mocked(newQuoteRepository.findById).mockResolvedValue(undefined as never);
    await bookingService.convertQuoteToBooking("q1", "HAY-1234567", "S1", ORG).catch(() => undefined);
    expect(linked).not.toHaveBeenCalled();
  });
});

// Owner decision: agents and branch managers cannot edit or delete another shop's bookings. Writes use the
// shop-pinned write scope; the org-wide read scope is not enough.
describe("bookingService - writes use the shop-pinned write scope", () => {
  const AGENT = { orgId: "o1", branchId: "b1", orgRole: "agent", orgRoles: ["agent"], userId: "u1" } as never;

  beforeEach(() => {
    // The org-wide read scope would allow every one of these; only the write scope refuses.
    vi.mocked(bookingRepository.bookingInScope).mockResolvedValue(true as never);
    vi.mocked(bookingRepository.transactionInScope).mockResolvedValue(true as never);
    vi.mocked(bookingRepository.bookingInScopeForWrite).mockResolvedValue(false as never);
    vi.mocked(bookingRepository.transactionInScopeForWrite).mockResolvedValue(false as never);
  });

  const writes: Array<[string, () => Promise<unknown>]> = [
    ["updateBooking", () => bookingService.updateBooking("b1", { title: "x" } as never, AGENT)],
    ["deleteBooking", () => bookingService.deleteBooking("b1", AGENT)],
    ["addFlight", () => bookingService.addFlight("b1", {} as never, AGENT)],
    ["addAccommodation", () => bookingService.addAccommodation("b1", {} as never, AGENT)],
    ["removeFlight", () => bookingService.removeFlight("b1", "f1", AGENT)],
    ["removeAccommodation", () => bookingService.removeAccommodation("b1", "a1", AGENT)],
    ["createBooking", () => bookingService.createBooking({ transaction_id: "t1" } as never, AGENT)],
  ];

  for (const [name, call] of writes) {
    it(`${name} is a 403 'This deal belongs to another shop' outside the caller's write scope and writes nothing`, async () => {
      await expect(call()).rejects.toMatchObject({ statusCode: 403, message: "This deal belongs to another shop" });
      expect(bookingRepository.update).not.toHaveBeenCalled();
      expect(bookingRepository.remove).not.toHaveBeenCalled();
      expect(bookingRepository.create).not.toHaveBeenCalled();
      expect(bookingRepository.removeFlight).not.toHaveBeenCalled();
      expect(bookingRepository.removeAccommodation).not.toHaveBeenCalled();
    });
  }

  it("convertQuoteToBooking is a 403 when the quote's deal is another shop's", async () => {
    vi.mocked(newQuoteRepository.findById).mockResolvedValue({ id: "q1", transaction_id: "t1" } as never);
    await expect(bookingService.convertQuoteToBooking("q1", "HAY-1234567", "X", AGENT)).rejects.toMatchObject({ statusCode: 403 });
    expect(bookingRepository.create).not.toHaveBeenCalled();
  });

  it("a booking that is neither writable nor readable is a plain 404", async () => {
    vi.mocked(bookingRepository.bookingInScope).mockResolvedValue(false as never);
    await expect(bookingService.deleteBooking("b1", AGENT)).rejects.toMatchObject({ statusCode: 404, message: "Booking not found" });
  });

  it("tags are a write: updateBookingTags uses the write scope", async () => {
    await expect(bookingService.updateBookingTags("b1", ["x"], AGENT)).rejects.toMatchObject({ statusCode: 403 });
  });

  it("booking child ids are compared case-insensitively and a child body cannot re-parent", async () => {
    vi.mocked(bookingRepository.bookingInScopeForWrite).mockResolvedValue(true as never);
    vi.mocked(bookingRepository.findChildBookingId).mockResolvedValue("ABC00000-0000-4000-8000-000000000001" as never);
    await bookingService.removeFlight("abc00000-0000-4000-8000-000000000001", "f1", AGENT);
    expect(bookingRepository.removeFlight).toHaveBeenCalledWith("f1");
    vi.mocked(bookingRepository.addFlight).mockResolvedValue({ id: "f2" } as never);
    await bookingService.addFlight("b1", { flight_number: "X", booking_id: "other", id: "evil" } as never, AGENT);
    expect(bookingRepository.addFlight).toHaveBeenCalledWith({ flight_number: "X", booking_id: "b1" });
  });

  it("reads still use the org-wide record scope", async () => {
    vi.mocked(bookingRepository.findById).mockResolvedValue({ id: "b1" } as never);
    await bookingService.getBookingById("b1", AGENT);
    expect(bookingRepository.bookingInScope).toHaveBeenCalledWith("b1", AGENT);
    expect(bookingRepository.bookingInScopeForWrite).not.toHaveBeenCalled();
  });
});

describe("bookingService - booking children are reachable only through their own booking", () => {
  const AGENT = { orgId: "o1", branchId: "b1", orgRole: "agent", orgRoles: ["agent"], userId: "u1" } as never;

  beforeEach(() => {
    vi.mocked(bookingRepository.bookingInScopeForWrite).mockResolvedValue(true as never);
  });

  it("removes a flight addressed through its own booking", async () => {
    vi.mocked(bookingRepository.findChildBookingId).mockResolvedValue("bA" as never);
    await bookingService.removeFlight("bA", "f1", AGENT);
    expect(bookingRepository.findChildBookingId).toHaveBeenCalledWith("flight", "f1");
    expect(bookingRepository.removeFlight).toHaveBeenCalledWith("f1");
  });

  it("removeFlight is a 404 when the flight belongs to a different booking than the path's", async () => {
    vi.mocked(bookingRepository.findChildBookingId).mockResolvedValue("bB" as never);
    await expect(bookingService.removeFlight("bA", "f1", AGENT)).rejects.toMatchObject({ statusCode: 404 });
    expect(bookingRepository.removeFlight).not.toHaveBeenCalled();
  });

  it("removeAccommodation is a 404 when the accommodation belongs to a different booking than the path's", async () => {
    vi.mocked(bookingRepository.findChildBookingId).mockResolvedValue("bB" as never);
    await expect(bookingService.removeAccommodation("bA", "a1", AGENT)).rejects.toMatchObject({ statusCode: 404 });
    expect(bookingRepository.findChildBookingId).toHaveBeenCalledWith("accommodation", "a1");
    expect(bookingRepository.removeAccommodation).not.toHaveBeenCalled();
  });

  it("removeFlight is a 404 when the flight does not exist", async () => {
    vi.mocked(bookingRepository.findChildBookingId).mockResolvedValue(null as never);
    await expect(bookingService.removeFlight("bA", "f1", AGENT)).rejects.toMatchObject({ statusCode: 404 });
    expect(bookingRepository.removeFlight).not.toHaveBeenCalled();
  });
});

describe("the booking confirmation is about the booking that was just created", () => {
  beforeEach(() => {
    vi.mocked(transactionRepository.findById).mockResolvedValue({ id: "t1", org_id: null, client_id: "c1" } as never);
    vi.mocked(bookingRepository.findByTransactionId).mockResolvedValue(undefined as never);
    vi.mocked(bookingRepository.create).mockResolvedValue({ id: "b-new", travel_date: null, package_commission: null } as never);
    vi.mocked(bookingRepository.countByClientId).mockResolvedValue(1 as never);
    vi.mocked(neonClientRepository.findById).mockResolvedValue({ id: "c1" } as never);
    vi.mocked(newQuoteRepository.findById).mockResolvedValue({ id: "q1", transaction_id: "t1", sales_price: "900", adult: 3, child: 0, discounts: "0", service_charge: "0" } as never);
    vi.mocked(newQuoteRepository.findWithDetails).mockResolvedValue({ flights: [], accommodations: [], passengers: [] } as never);
    vi.mocked(quoteImageRepository.getByQuoteId).mockResolvedValue([] as never);
  });

  it("createBooking passes the new booking's id with the trigger", async () => {
    await bookingService.createBooking({ transaction_id: "t1", sales_price: "600", adult: 2, child: 0 } as never, TRUSTED);
    expect(fireAutoTriggerForClient).toHaveBeenCalledWith(
      expect.objectContaining({ clientId: "c1", autoTrigger: "on_booking_create", triggerSource: "booking.createBooking", bookingId: "b-new" }),
    );
  });

  it("createBooking sets the deal on_booking AND active in one update (a lost quote must not hide the booking)", async () => {
    await bookingService.createBooking({ transaction_id: "t1", sales_price: "600", adult: 2, child: 0 } as never, TRUSTED);
    expect(transactionRepository.update).toHaveBeenCalledWith("t1", { status: "on_booking", is_active: true });
  });

  it("convertQuoteToBooking passes the new booking's id with the trigger", async () => {
    await bookingService.convertQuoteToBooking("q1", "HAY-1234567", "S1", TRUSTED);
    expect(fireAutoTriggerForClient).toHaveBeenCalledWith(
      expect.objectContaining({ clientId: "c1", autoTrigger: "on_booking_create", triggerSource: "booking.convertQuoteToBooking", bookingId: "b-new" }),
    );
  });
});

describe("bookingService.updateBooking - hidden sections (null = delete, absent = untouched)", () => {
  beforeEach(() => {
    vi.mocked(bookingRepository.findById).mockResolvedValue({ id: "b1", transaction_id: "t1" } as never);
    vi.mocked(bookingRepository.findWithDetails).mockResolvedValue({ id: "b1" } as never);
  });

  it("explicit null outboundFlight / inboundFlight delete that direction's row", async () => {
    await bookingService.updateBooking("b1", { outboundFlight: null, inboundFlight: null } as never, TRUSTED);
    expect(bookingRepository.deleteFlightsByType).toHaveBeenCalledWith("b1", "outbound");
    expect(bookingRepository.deleteFlightsByType).toHaveBeenCalledWith("b1", "inbound");
    expect(bookingRepository.upsertFlightByType).not.toHaveBeenCalled();
  });

  it("explicit null primaryAccommodation deletes the primary accommodation only", async () => {
    await bookingService.updateBooking("b1", { primaryAccommodation: null } as never, TRUSTED);
    expect(bookingRepository.deletePrimaryAccommodation).toHaveBeenCalledWith("b1");
    expect(bookingRepository.upsertPrimaryAccommodation).not.toHaveBeenCalled();
    expect(bookingRepository.replaceExtraAccommodations).not.toHaveBeenCalled();
  });

  it("absent keys leave flights and accommodation untouched", async () => {
    await bookingService.updateBooking("b1", { title: "x" } as never, TRUSTED);
    expect(bookingRepository.deleteFlightsByType).not.toHaveBeenCalled();
    expect(bookingRepository.deletePrimaryAccommodation).not.toHaveBeenCalled();
    expect(bookingRepository.upsertFlightByType).not.toHaveBeenCalled();
    expect(bookingRepository.upsertPrimaryAccommodation).not.toHaveBeenCalled();
  });

  it("one-way: outbound only saves just the outbound row", async () => {
    await bookingService.updateBooking("b1", { outboundFlight: { flight_number: "BA1" } } as never, TRUSTED);
    expect(bookingRepository.upsertFlightByType).toHaveBeenCalledTimes(1);
    expect(bookingRepository.upsertFlightByType).toHaveBeenCalledWith("b1", "outbound", { flight_number: "BA1" });
  });

  it("persists star_rating and rejects an out-of-range one", async () => {
    await bookingService.updateBooking("b1", { primaryAccommodation: { star_rating: 5 } } as never, TRUSTED);
    expect(bookingRepository.upsertPrimaryAccommodation).toHaveBeenCalledWith("b1", { star_rating: 5 });
    await expect(bookingService.updateBooking("b1", { primaryAccommodation: { star_rating: 0 } } as never, TRUSTED)).rejects.toMatchObject({ statusCode: 400 });
  });

  it("accepts num_of_nights 0 (Flight Only)", async () => {
    vi.mocked(bookingRepository.update).mockResolvedValue({ id: "b1", transaction_id: "t1" } as never);
    await bookingService.updateBooking("b1", { num_of_nights: 0 } as never, TRUSTED);
    expect(vi.mocked(bookingRepository.update).mock.calls[0][1]).toMatchObject({ num_of_nights: 0 });
  });

  it("re-syncs the checklist when the travel date or the nights change, and not for other edits", async () => {
    vi.mocked(bookingRepository.update).mockResolvedValue({ id: "b1", transaction_id: "t1" } as never);
    vi.mocked(bookingChecklistSync.syncBooking).mockClear();
    await bookingService.updateBooking("b1", { num_of_nights: 3 } as never, TRUSTED);
    expect(bookingChecklistSync.syncBooking).toHaveBeenCalledWith("b1");
    vi.mocked(bookingChecklistSync.syncBooking).mockClear();
    await bookingService.updateBooking("b1", { title: "Crete" } as never, TRUSTED);
    expect(bookingChecklistSync.syncBooking).not.toHaveBeenCalled();
  });
});

describe("bookingService.updateBooking — deal.lost log", () => {
  it("logs deal.lost when a booking moves into LOST, and not when it was already LOST or another field changes", async () => {
    const record = vi.spyOn(activityLogService, "recordEntity").mockImplementation(() => undefined);
    vi.mocked(bookingRepository.update).mockResolvedValue({ id: "b1", transaction_id: "t1" } as never);

    vi.mocked(bookingRepository.findById).mockResolvedValue({ id: "b1", booking_status: "BOOKED" } as never);
    await bookingService.updateBooking("b1", { booking_status: "LOST" } as never, TRUSTED);
    expect(record).toHaveBeenCalledWith(TRUSTED, "deal.lost", { type: "deal", id: "t1" }, expect.anything());

    record.mockClear();
    vi.mocked(bookingRepository.findById).mockResolvedValue({ id: "b1", booking_status: "LOST" } as never);
    await bookingService.updateBooking("b1", { booking_status: "LOST" } as never, TRUSTED);
    await bookingService.updateBooking("b1", { title: "Renamed" } as never, TRUSTED);
    expect(record.mock.calls.some((c) => c[1] === "deal.lost")).toBe(false);
    record.mockRestore();
  });
});
