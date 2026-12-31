import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("./quote.repository", () => ({
  newQuoteRepository: {
    countFreeQuoteBoardFacets: vi.fn(),
    quoteInScope: vi.fn(),
    transactionInScope: vi.fn(),
    quoteInScopeForWrite: vi.fn(),
    transactionInScopeForWrite: vi.fn(),
    findChildQuoteId: vi.fn(),
    findTitleAndPortalVisibilityById: vi.fn(),
    isLivePortalDeal: vi.fn(),
    findById: vi.fn(),
    findWithDetails: vi.fn(),
    create: vi.fn(),
    update: vi.fn(),
    remove: vi.fn(),
    promoteSiblingAndRemove: vi.fn(),
    findLostSiblings: vi.fn(),
    countActiveSiblings: vi.fn(),
    findCurrentPrimary: vi.fn(),
    flipPrimary: vi.fn(),
    createReplacingDeadPrimary: vi.fn(),
    replaceChildPassengers: vi.fn(),
    upsertFlightByType: vi.fn(),
    replaceConnectingLegs: vi.fn(),
    upsertPrimaryAccommodation: vi.fn(),
    deleteFlightsByType: vi.fn(),
    deletePrimaryAccommodation: vi.fn(),
    replaceTransfers: vi.fn(),
    replaceCarHires: vi.fn(),
    replaceAttractionTickets: vi.fn(),
    replaceLoungePasses: vi.fn(),
    replaceAirportParkings: vi.fn(),
    replaceExtraAccommodations: vi.fn(),
    upsertCruise: vi.fn(),
    saveImagesToAccommodation: vi.fn(),
    saveImagesToLodge: vi.fn(),
    isEmbeddableFreeQuote: vi.fn(),
    findFreeQuotesPaginated: vi.fn(),
    findFreeQuoteCardById: vi.fn(),
    countFreeQuotesBySocialStatus: vi.fn(),
    findRecentClientEngagement: vi.fn(),
    getServiceCommission: vi.fn(),
    getExtrasTotal: vi.fn(),
    setAccepted: vi.fn(),
    findTourOperatorIds: vi.fn(),
    findFlightTourOperatorId: vi.fn(),
    findAccommodationTourOperatorId: vi.fn(),
    addFlight: vi.fn(),
    updateFlight: vi.fn(),
    updateAccommodation: vi.fn(),
    addAccommodation: vi.fn(),
    addTransfer: vi.fn(),
    addPassenger: vi.fn(),
    removeFlight: vi.fn(),
    removeAccommodation: vi.fn(),
    removeTransfer: vi.fn(),
    removePassenger: vi.fn(),
  },
}));
// The REAL link service runs; only its repository is faked.
vi.mock("../tour-operator/org-tour-operator.repository", () => ({
  orgTourOperatorRepository: { findLinkedOperatorIds: vi.fn() },
}));
vi.mock("../transaction/transaction.repository", () => ({
  transactionRepository: { findById: vi.fn(), update: vi.fn(), create: vi.fn() },
}));
vi.mock("../booking/booking.repository", () => ({ bookingRepository: { findByTransactionId: vi.fn() } }));
vi.mock("./quote-image.repository", () => ({ quoteImageRepository: { addImages: vi.fn(), getByQuoteId: vi.fn() } }));
vi.mock("../notification/push-notification.service", () => ({ pushNotificationService: { sendToOrg: vi.fn() } }));
vi.mock("../../settings/catalogue-history/catalogue-history.record", () => ({ recordCatalogueCreates: vi.fn() }));
vi.mock("../tag/tag.service", () => ({ tagService: { addQuoteTags: vi.fn(), updateQuoteTags: vi.fn(), detachQuoteTag: vi.fn() } }));
vi.mock("../task/task.service", () => ({ taskService: { completeByEntity: vi.fn() } }));
vi.mock("../enquiry/enquiry.repository", () => ({ enquiryTableRepository: { findByTransactionId: vi.fn() } }));
vi.mock("../destination-guru/destination-guru.service", () => ({ destinationGuruService: { generate: vi.fn() } }));
vi.mock("../ai-embeddings/ai-embeddings.service", () => ({
  aiEmbeddingsService: { syncSource: vi.fn(), removeSource: vi.fn(), removeSourceById: vi.fn() },
}));

import { newQuoteService } from "./quote.service";
import { portalPushCooldown } from "./portal-push-cooldown";
import { newQuoteRepository } from "./quote.repository";
import { pushNotificationService } from "../notification/push-notification.service";
import { transactionRepository } from "../transaction/transaction.repository";
import { activityLogService } from "../activity-log/activity-log.service";
import { aiEmbeddingsService } from "../ai-embeddings/ai-embeddings.service";
import { quoteImageRepository } from "./quote-image.repository";
import { taskService } from "../task/task.service";
import { enquiryTableRepository } from "../enquiry/enquiry.repository";
import { orgTourOperatorRepository } from "../tour-operator/org-tour-operator.repository";
import { tagService } from "../tag/tag.service";
import { recordCatalogueCreates } from "../../settings/catalogue-history/catalogue-history.record";
import { bookingRepository } from "../booking/booking.repository";

const TRUSTED = { orgId: null } as const;

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(newQuoteRepository.getServiceCommission).mockResolvedValue(0 as never);
  vi.mocked(newQuoteRepository.getExtrasTotal).mockResolvedValue(0 as never);
  // Default: scope assertions pass.
  vi.mocked(newQuoteRepository.quoteInScope).mockResolvedValue(true as never);
  vi.mocked(newQuoteRepository.transactionInScope).mockResolvedValue(true as never);
  vi.mocked(newQuoteRepository.quoteInScopeForWrite).mockResolvedValue(true as never);
  vi.mocked(newQuoteRepository.transactionInScopeForWrite).mockResolvedValue(true as never);
  // Default: no active siblings (lost guard passes by default).
  vi.mocked(newQuoteRepository.countActiveSiblings).mockResolvedValue(0 as never);
  // Default: the deal has no main quote yet.
  vi.mocked(newQuoteRepository.findCurrentPrimary).mockResolvedValue(undefined as never);
});

describe("newQuoteService.getQuoteWithDetails - deal_booking (the deal already has a booking)", () => {
  const base = { id: "q1", transaction_id: "t1", sales_price: "1", adult: 1, child: 0 };

  it("is null when the deal has no booking", async () => {
    vi.mocked(newQuoteRepository.findWithDetails).mockResolvedValue(base as never);
    vi.mocked(bookingRepository.findByTransactionId).mockResolvedValue(undefined as never);
    expect((await newQuoteService.getQuoteWithDetails("q1", TRUSTED)).deal_booking).toBeNull();
  });

  it("carries the booking's id, reference and status, and says when another quote was the one converted", async () => {
    vi.mocked(newQuoteRepository.findWithDetails).mockResolvedValue(base as never);
    vi.mocked(bookingRepository.findByTransactionId).mockResolvedValue({
      id: "b1", hays_ref: "HAY-1234567", supplier_ref: "S1", booking_status: "LOST", is_active: true, quote_id: "other",
    } as never);
    expect((await newQuoteService.getQuoteWithDetails("q1", TRUSTED)).deal_booking).toEqual({
      id: "b1", hays_ref: "HAY-1234567", supplier_ref: "S1", booking_status: "LOST", is_active: true, from_this_quote: false,
    });
  });

  it("a cancelled (not active) booking still counts as an existing booking", async () => {
    vi.mocked(newQuoteRepository.findWithDetails).mockResolvedValue(base as never);
    vi.mocked(bookingRepository.findByTransactionId).mockResolvedValue({ id: "b1", hays_ref: "H", supplier_ref: "S", booking_status: null, is_active: false, quote_id: "q1" } as never);
    expect((await newQuoteService.getQuoteWithDetails("q1", TRUSTED)).deal_booking).toMatchObject({ is_active: false, from_this_quote: true });
  });
});

describe("newQuoteService.getQuoteWithDetails — price math", () => {
  it("computes total_price and price_per_person from stored values", async () => {
    vi.mocked(newQuoteRepository.findWithDetails).mockResolvedValue({
      id: "q1",
      sales_price: "1000",
      discounts: "100",
      service_charge: "50",
      adult: 3,
      child: 0,
    } as never);

    const result = await newQuoteService.getQuoteWithDetails("q1", TRUSTED);

    expect(result.total_price).toBe("950.00"); // 1000 − 100 + 50
    expect(result.price_per_person).toBe("316.67"); // 950 / 3
  });

  it("S10: can_edit is false for a social media manager on a deal quote, true on a free quote, and follows the write scope for others", async () => {
    const smm = { orgId: "o1", orgRole: "social_media_manager", orgRoles: ["social_media_manager"], userId: "s1", branchId: null } as never;
    const agent = { orgId: "o1", orgRole: "agent", orgRoles: ["agent"], userId: "a1", branchId: "b1" } as never;

    vi.mocked(newQuoteRepository.findWithDetails).mockResolvedValue({ id: "q1", isFreeQuote: false, sales_price: "1", adult: 1, child: 0 } as never);
    expect((await newQuoteService.getQuoteWithDetails("q1", smm)).can_edit).toBe(false);
    expect((await newQuoteService.getQuoteWithDetails("q1", agent)).can_edit).toBe(true);

    vi.mocked(newQuoteRepository.quoteInScopeForWrite).mockResolvedValue(false as never);
    expect((await newQuoteService.getQuoteWithDetails("q1", agent)).can_edit).toBe(false);

    vi.mocked(newQuoteRepository.quoteInScopeForWrite).mockResolvedValue(true as never);
    vi.mocked(newQuoteRepository.findWithDetails).mockResolvedValue({ id: "q2", isFreeQuote: true, sales_price: "1", adult: 1, child: 0 } as never);
    expect((await newQuoteService.getQuoteWithDetails("q2", smm)).can_edit).toBe(true);
  });

  it("adds the line-item service_commission from the repository", async () => {
    vi.mocked(newQuoteRepository.findWithDetails).mockResolvedValue({ id: "q1", sales_price: "100", adult: 1, child: 0 } as never);
    vi.mocked(newQuoteRepository.getServiceCommission).mockResolvedValue(42.5 as never);

    const result = await newQuoteService.getQuoteWithDetails("q1", TRUSTED);

    expect(newQuoteRepository.getServiceCommission).toHaveBeenCalledWith("q1");
    expect(result.service_commission).toBe(42.5);
  });

  it("adds the not-included extras total to total_price and exposes it as extras_total", async () => {
    vi.mocked(newQuoteRepository.findWithDetails).mockResolvedValue({ id: "q1", sales_price: "1000", discounts: "100", service_charge: "20", adult: 1, child: 0 } as never);
    vi.mocked(newQuoteRepository.getExtrasTotal).mockResolvedValue(150 as never);

    const result = await newQuoteService.getQuoteWithDetails("q1", TRUSTED);

    expect(newQuoteRepository.getExtrasTotal).toHaveBeenCalledWith("q1");
    expect(result.extras_total).toBe(150);
    expect(result.total_price).toBe("1070.00");
  });

  it("throws 404 when the quote does not exist", async () => {
    vi.mocked(newQuoteRepository.findWithDetails).mockResolvedValue(undefined as never);

    await expect(newQuoteService.getQuoteWithDetails("missing", TRUSTED)).rejects.toMatchObject({
      statusCode: 404,
    });
  });
});

describe("newQuoteService.createQuote", () => {
  it("throws 404 when the transaction does not exist", async () => {
    vi.mocked(transactionRepository.findById).mockResolvedValue(undefined as never);

    await expect(
      newQuoteService.createQuote({ transaction_id: "t1", isFreeQuote: true } as never, TRUSTED),
    ).rejects.toMatchObject({ statusCode: 404 });
    expect(newQuoteRepository.create).not.toHaveBeenCalled();
  });

  it("drops unacceptable image strings (null, //cdn, bare www., private proxy key), stores the good ones and reports the rest", async () => {
    vi.mocked(transactionRepository.findById).mockResolvedValue({ id: "t1", org_id: null, status: "on_quote", is_test: true } as never);
    vi.mocked(newQuoteRepository.create).mockResolvedValue({ id: "q9" } as never);
    const privateProxy = "/api/v2/files/img?key=client-files%2F1.pdf";

    const result = await newQuoteService.createQuote(
      { transaction_id: "t1", images: ["https://cdn.test/ok.jpg", null, "//cdn.test/x.jpg", "www.cdn.test/y.jpg", privateProxy] } as never,
      TRUSTED,
    );

    expect(quoteImageRepository.addImages).toHaveBeenCalledWith("q9", ["https://cdn.test/ok.jpg"]);
    expect(result.skippedImageUrls).toEqual(["(not an image link)", "//cdn.test/x.jpg", "www.cdn.test/y.jpg", privateProxy]);
  });

  it("a gallery of only bad strings still creates the quote, with no image write", async () => {
    vi.mocked(transactionRepository.findById).mockResolvedValue({ id: "t1", org_id: null, status: "on_quote", is_test: true } as never);
    vi.mocked(newQuoteRepository.create).mockResolvedValue({ id: "q9" } as never);
    const result = await newQuoteService.createQuote({ transaction_id: "t1", images: [null] } as never, TRUSTED);
    expect(newQuoteRepository.create).toHaveBeenCalledOnce();
    expect(quoteImageRepository.addImages).not.toHaveBeenCalled();
    expect(result.skippedImageUrls).toEqual(["(not an image link)"]);
  });

  it("stores a quote posted as main as a copy when the deal already has a main quote", async () => {
    vi.mocked(transactionRepository.findById).mockResolvedValue({ id: "t1", org_id: null, status: "on_quote", is_test: true } as never);
    vi.mocked(newQuoteRepository.findCurrentPrimary).mockResolvedValue({ id: "main" } as never);
    vi.mocked(newQuoteRepository.create).mockResolvedValue({ id: "q2" } as never);

    await newQuoteService.createQuote({ transaction_id: "t1", isQuoteCopy: false } as never, TRUSTED);

    expect(newQuoteRepository.findCurrentPrimary).toHaveBeenCalledWith("t1");
    expect(vi.mocked(newQuoteRepository.create).mock.calls[0][0]).toMatchObject({ isQuoteCopy: true });
  });

  it("treats a missing isQuoteCopy as main and still stores it as a copy when a main exists", async () => {
    vi.mocked(transactionRepository.findById).mockResolvedValue({ id: "t1", org_id: null, status: "on_quote", is_test: true } as never);
    vi.mocked(newQuoteRepository.findCurrentPrimary).mockResolvedValue({ id: "main" } as never);
    vi.mocked(newQuoteRepository.create).mockResolvedValue({ id: "q2" } as never);

    await newQuoteService.createQuote({ transaction_id: "t1" } as never, TRUSTED);

    expect(vi.mocked(newQuoteRepository.create).mock.calls[0][0]).toMatchObject({ isQuoteCopy: true });
  });

  // [dead main's status, deal.is_active, id the repository is asked to reactivate]
  it.each([
    ["lost", false, "t1"], // inactive deal reactivated
    ["lost", true, undefined], // already-active deal untouched
    ["archived", true, undefined], // archived, never lost: nothing changes
    ["archived", false, undefined], // archived never reactivates
  ] as const)("main is %s and deal is_active=%s: the new quote becomes main atomically (reactivate: %s)", async (status, isActive, reactivate) => {
    vi.mocked(transactionRepository.findById).mockResolvedValue({ id: "t1", org_id: null, status: "on_quote", is_test: true, is_active: isActive } as never);
    vi.mocked(newQuoteRepository.findCurrentPrimary).mockResolvedValue({ id: "dead", quote_status: status } as never);
    vi.mocked(newQuoteRepository.createReplacingDeadPrimary).mockResolvedValue({ quote: { id: "q2", isQuoteCopy: false }, promoted: true } as never);

    const q = await newQuoteService.createQuote({ transaction_id: "t1", isQuoteCopy: false } as never, TRUSTED);

    // Insert + takeover happen in ONE repository call (no bare create), so a failed swap leaves no stray copy.
    expect(newQuoteRepository.create).not.toHaveBeenCalled();
    expect(newQuoteRepository.createReplacingDeadPrimary).toHaveBeenCalledWith(expect.objectContaining({ transaction_id: "t1" }), "dead", reactivate);
    expect(q).toMatchObject({ id: "q2", isQuoteCopy: false });
  });

  it("a failed takeover rejects and nothing else is written", async () => {
    vi.mocked(transactionRepository.findById).mockResolvedValue({ id: "t1", org_id: null, status: "on_quote", is_test: true, is_active: false } as never);
    vi.mocked(newQuoteRepository.findCurrentPrimary).mockResolvedValue({ id: "dead", quote_status: "lost" } as never);
    vi.mocked(newQuoteRepository.createReplacingDeadPrimary).mockRejectedValue(new Error("boom"));
    await expect(newQuoteService.createQuote({ transaction_id: "t1" } as never, TRUSTED)).rejects.toThrow("boom");
    expect(newQuoteRepository.create).not.toHaveBeenCalled();
  });

  it("keeps the copy when a concurrent request already replaced the dead main", async () => {
    vi.mocked(transactionRepository.findById).mockResolvedValue({ id: "t1", org_id: null, status: "on_quote", is_test: true, is_active: false } as never);
    vi.mocked(newQuoteRepository.findCurrentPrimary).mockResolvedValue({ id: "dead", quote_status: "lost" } as never);
    vi.mocked(newQuoteRepository.createReplacingDeadPrimary).mockResolvedValue({ quote: { id: "q3", isQuoteCopy: true }, promoted: false } as never);
    const q = await newQuoteService.createQuote({ transaction_id: "t1" } as never, TRUSTED);
    expect(q).toMatchObject({ id: "q3", isQuoteCopy: true });
  });

  it.each([
    ["a caller-supplied lost status", { quote_status: "lost" }],
    ["a caller-supplied archived status", { quote_status: "archived" }],
    ["a free quote", { isFreeQuote: true }],
  ])("%s never takes over a dead main nor reactivates the deal: it is stored as a plain copy", async (_name, extra) => {
    vi.mocked(transactionRepository.findById).mockResolvedValue({ id: "t1", org_id: null, status: "on_quote", is_test: true, is_active: false } as never);
    vi.mocked(newQuoteRepository.findCurrentPrimary).mockResolvedValue({ id: "dead", quote_status: "lost" } as never);
    vi.mocked(newQuoteRepository.create).mockResolvedValue({ id: "q2", isQuoteCopy: true } as never);

    await newQuoteService.createQuote({ transaction_id: "t1", ...extra } as never, TRUSTED);

    expect(newQuoteRepository.createReplacingDeadPrimary).not.toHaveBeenCalled();
    expect(vi.mocked(newQuoteRepository.create).mock.calls[0][0]).toMatchObject({ isQuoteCopy: true });
  });

  it("does not swap or reactivate when the existing main is live, even on an inactive deal", async () => {
    vi.mocked(transactionRepository.findById).mockResolvedValue({ id: "t1", org_id: null, status: "on_quote", is_test: true, is_active: false } as never);
    vi.mocked(newQuoteRepository.findCurrentPrimary).mockResolvedValue({ id: "main", quote_status: "in_play" } as never);
    vi.mocked(newQuoteRepository.create).mockResolvedValue({ id: "q2" } as never);

    await newQuoteService.createQuote({ transaction_id: "t1" } as never, TRUSTED);

    expect(newQuoteRepository.createReplacingDeadPrimary).not.toHaveBeenCalled();
    expect(newQuoteRepository.flipPrimary).not.toHaveBeenCalled();
  });

  it("keeps the first quote on a deal as main", async () => {
    vi.mocked(transactionRepository.findById).mockResolvedValue({ id: "t1", org_id: null, status: "on_enquiry", is_test: true } as never);
    vi.mocked(newQuoteRepository.create).mockResolvedValue({ id: "q1" } as never);

    await newQuoteService.createQuote({ transaction_id: "t1", isQuoteCopy: false } as never, TRUSTED);

    expect(vi.mocked(newQuoteRepository.create).mock.calls[0][0]).toMatchObject({ isQuoteCopy: false });
  });

  it("leaves an explicit copy as a copy without looking up the main", async () => {
    vi.mocked(transactionRepository.findById).mockResolvedValue({ id: "t1", org_id: null, status: "on_quote", is_test: true } as never);
    vi.mocked(newQuoteRepository.create).mockResolvedValue({ id: "q2" } as never);

    await newQuoteService.createQuote({ transaction_id: "t1", isQuoteCopy: true } as never, TRUSTED);

    expect(newQuoteRepository.findCurrentPrimary).not.toHaveBeenCalled();
    expect(vi.mocked(newQuoteRepository.create).mock.calls[0][0]).toMatchObject({ isQuoteCopy: true });
  });

  it("computes price_per_person when the caller did not supply one", async () => {
    vi.mocked(transactionRepository.findById).mockResolvedValue({ id: "t1", org_id: null, status: "on_quote" } as never);
    vi.mocked(newQuoteRepository.create).mockResolvedValue({ id: "q1" } as never);

    await newQuoteService.createQuote(
      { transaction_id: "t1", isFreeQuote: true, sales_price: "600", adult: 2, child: 0 } as never,
      TRUSTED,
    );

    expect(vi.mocked(newQuoteRepository.create).mock.calls[0][0]).toMatchObject({
      price_per_person: "300.00", // 600 / 2
    });
  });

  it("never persists accepted_at / accepted_by supplied on create", async () => {
    vi.mocked(transactionRepository.findById).mockResolvedValue({ id: "t1", org_id: null, status: "on_quote" } as never);
    vi.mocked(newQuoteRepository.create).mockResolvedValue({ id: "q1" } as never);

    await newQuoteService.createQuote(
      { transaction_id: "t1", isFreeQuote: true, sales_price: "600", adult: 2, accepted_at: new Date(), accepted_by: "u9", quote_sent_at: new Date(), quote_sent_via: "link", quote_token: "tok" } as never,
      TRUSTED,
    );

    const written = vi.mocked(newQuoteRepository.create).mock.calls[0][0] as Record<string, unknown>;
    expect(written).not.toHaveProperty("accepted_at");
    expect(written).not.toHaveProperty("accepted_by");
    expect(written).not.toHaveProperty("quote_sent_at");
    expect(written).not.toHaveProperty("quote_sent_via");
    expect(written).not.toHaveProperty("quote_token");
  });

  it("preserves a non-zero price_per_person supplied by the caller", async () => {
    vi.mocked(transactionRepository.findById).mockResolvedValue({ id: "t1", org_id: null, status: "on_quote" } as never);
    vi.mocked(newQuoteRepository.create).mockResolvedValue({ id: "q1" } as never);

    await newQuoteService.createQuote(
      { transaction_id: "t1", isFreeQuote: true, sales_price: "600", adult: 2, price_per_person: "999.99" } as never,
      TRUSTED,
    );

    expect(vi.mocked(newQuoteRepository.create).mock.calls[0][0]).toMatchObject({
      price_per_person: "999.99",
    });
  });

  it("excludes discounts and service_charge from a free quote, computing price_per_person from the undiscounted figures", async () => {
    vi.mocked(transactionRepository.findById).mockResolvedValue({ id: "t1", org_id: null, status: "on_quote" } as never);
    vi.mocked(newQuoteRepository.create).mockResolvedValue({ id: "q1" } as never);

    await newQuoteService.createQuote(
      {
        transaction_id: "t1", isFreeQuote: true, sales_price: "600", adult: 2, child: 0,
        discounts: "100", service_charge: "50",
      } as never,
      TRUSTED,
    );

    expect(vi.mocked(newQuoteRepository.create).mock.calls[0][0]).toMatchObject({
      discounts: null,
      service_charge: null,
      price_per_person: "300.00", // 600 / 2 — undiscounted, not (600-100+50)/2
    });
  });

  it("overrides a caller-supplied price_per_person when a free quote's discount/service_charge is actually cleared", async () => {
    vi.mocked(transactionRepository.findById).mockResolvedValue({ id: "t1", org_id: null, status: "on_quote" } as never);
    vi.mocked(newQuoteRepository.create).mockResolvedValue({ id: "q1" } as never);

    await newQuoteService.createQuote(
      {
        transaction_id: "t1", isFreeQuote: true, sales_price: "600", adult: 2, child: 0,
        discounts: "100", service_charge: "50", price_per_person: "999.99",
      } as never,
      TRUSTED,
    );

    // The supplied 999.99 was computed WITH the discount/service charge — once
    // those are stripped for a free quote, it's stale and must be recomputed
    // from the undiscounted figures, not preserved.
    expect(vi.mocked(newQuoteRepository.create).mock.calls[0][0]).toMatchObject({
      discounts: null,
      service_charge: null,
      price_per_person: "300.00", // 600 / 2
    });
  });
});

describe("newQuoteService.updateQuote", () => {
  it("S8: an unacceptable image string is refused (400) before ANY write is made", async () => {
    vi.mocked(newQuoteRepository.findById).mockResolvedValue({ id: "q1", transaction_id: "t1", quote_status: "quoted" } as never);
    vi.mocked(newQuoteRepository.update).mockResolvedValue({ id: "q1", transaction_id: "t1" } as never);

    await expect(
      newQuoteService.updateQuote(
        "q1",
        { title: "Renamed", transfers: [{}], tags: ["x"], images: ["/api/v2/files/img?key=client-files%2F1.pdf"], quote_status: "lost" } as never,
        TRUSTED,
      ),
    ).rejects.toMatchObject({ statusCode: 400 });

    expect(newQuoteRepository.update).not.toHaveBeenCalled();
    expect(newQuoteRepository.replaceTransfers).not.toHaveBeenCalled();
    expect(vi.mocked(tagService.updateQuoteTags)).not.toHaveBeenCalled();
    expect(quoteImageRepository.addImages).not.toHaveBeenCalled();
    expect(transactionRepository.update).not.toHaveBeenCalled();
  });

  it("recomputes price_per_person when a price input changes", async () => {
    vi.mocked(newQuoteRepository.findById).mockResolvedValue({
      id: "q1",
      sales_price: "900",
      adult: 2,
      child: 0,
      discounts: "0",
      service_charge: "0",
      quote_status: "PENDING",
      transaction_id: "t1",
    } as never);
    vi.mocked(newQuoteRepository.update).mockResolvedValue({ id: "q1", transaction_id: "t1", quote_status: "PENDING" } as never);
    vi.mocked(newQuoteRepository.findWithDetails).mockResolvedValue({ id: "q1" } as never);

    await newQuoteService.updateQuote("q1", { sales_price: "1000" } as never, TRUSTED);

    expect(vi.mocked(newQuoteRepository.update).mock.calls[0][1]).toMatchObject({
      sales_price: "1000",
      price_per_person: "500.00", // 1000 / 2
    });
  });

  it("deactivates the quote and its transaction when marked lost", async () => {
    vi.mocked(newQuoteRepository.findById).mockResolvedValue({
      id: "q1",
      transaction_id: "t1",
      quote_status: "quoted",
      isQuoteCopy: true,
    } as never);
    vi.mocked(newQuoteRepository.update).mockResolvedValue({ id: "q1", transaction_id: "t1", quote_status: "lost" } as never);
    vi.mocked(newQuoteRepository.findWithDetails).mockResolvedValue({ id: "q1" } as never);

    await newQuoteService.updateQuote("q1", { quote_status: "lost" } as never, TRUSTED);

    expect(newQuoteRepository.update).toHaveBeenCalledWith("q1", { is_active: false });
    expect(transactionRepository.update).toHaveBeenCalledWith("t1", { is_active: false });
  });

  it("still deactivates the transaction when lost on an on_quote transaction", async () => {
    vi.mocked(newQuoteRepository.findById).mockResolvedValue({ id: "q1", transaction_id: "t1", quote_status: "quoted" } as never);
    vi.mocked(newQuoteRepository.update).mockResolvedValue({ id: "q1", transaction_id: "t1", quote_status: "lost" } as never);
    vi.mocked(newQuoteRepository.findWithDetails).mockResolvedValue({ id: "q1" } as never);
    vi.mocked(transactionRepository.findById).mockResolvedValue({ id: "t1", status: "on_quote" } as never);

    await newQuoteService.updateQuote("q1", { quote_status: "lost" } as never, TRUSTED);

    expect(newQuoteRepository.update).toHaveBeenCalledWith("q1", { is_active: false });
    expect(transactionRepository.update).toHaveBeenCalledWith("t1", { is_active: false });
  });

  it("does NOT deactivate the transaction when lost on an on_booking transaction, but still deactivates the quote", async () => {
    vi.mocked(newQuoteRepository.findById).mockResolvedValue({ id: "q1", transaction_id: "t1", quote_status: "quoted" } as never);
    vi.mocked(newQuoteRepository.update).mockResolvedValue({ id: "q1", transaction_id: "t1", quote_status: "lost" } as never);
    vi.mocked(newQuoteRepository.findWithDetails).mockResolvedValue({ id: "q1" } as never);
    vi.mocked(transactionRepository.findById).mockResolvedValue({ id: "t1", status: "on_booking" } as never);

    await newQuoteService.updateQuote("q1", { quote_status: "lost" } as never, TRUSTED);

    expect(newQuoteRepository.update).toHaveBeenCalledWith("q1", { is_active: false });
    expect(transactionRepository.update).not.toHaveBeenCalledWith("t1", { is_active: false });
  });

  it("reactivates the quote and transaction when moving off lost with no lost siblings", async () => {
    vi.mocked(newQuoteRepository.findById).mockResolvedValue({ id: "q1", transaction_id: "t1", quote_status: "lost" } as never);
    vi.mocked(newQuoteRepository.update).mockResolvedValue({ id: "q1", transaction_id: "t1", quote_status: "quoted" } as never);
    vi.mocked(newQuoteRepository.findLostSiblings).mockResolvedValue([] as never);
    vi.mocked(newQuoteRepository.findWithDetails).mockResolvedValue({ id: "q1" } as never);

    await newQuoteService.updateQuote("q1", { quote_status: "quoted" } as never, TRUSTED);

    expect(newQuoteRepository.update).toHaveBeenCalledWith("q1", { is_active: true });
    expect(transactionRepository.update).toHaveBeenCalledWith("t1", { is_active: true });
  });

  it("persists childAges when an edit submits them, so ages survive the round trip", async () => {
    vi.mocked(newQuoteRepository.findById).mockResolvedValue({
      id: "q1",
      transaction_id: "t1",
      quote_status: "quoted",
    } as never);
    vi.mocked(newQuoteRepository.findWithDetails).mockResolvedValue({ id: "q1" } as never);

    await newQuoteService.updateQuote("q1", { childAges: [5, 8] } as never, TRUSTED);

    expect(newQuoteRepository.replaceChildPassengers).toHaveBeenCalledWith("q1", "quote", [5, 8]);
  });

  it("clears childAges when an edit explicitly submits an empty array", async () => {
    vi.mocked(newQuoteRepository.findById).mockResolvedValue({
      id: "q1",
      transaction_id: "t1",
      quote_status: "quoted",
    } as never);
    vi.mocked(newQuoteRepository.findWithDetails).mockResolvedValue({ id: "q1" } as never);

    await newQuoteService.updateQuote("q1", { childAges: [] } as never, TRUSTED);

    expect(newQuoteRepository.replaceChildPassengers).toHaveBeenCalledWith("q1", "quote", []);
  });
});

describe("newQuoteService.setAccepted", () => {
  const detail = { id: "q1", service_commission: 0 };
  beforeEach(() => {
    vi.mocked(newQuoteRepository.findById).mockResolvedValue({ id: "q1", isFreeQuote: false, accepted_at: null } as never);
    vi.mocked(newQuoteRepository.setAccepted).mockResolvedValue({ id: "q1" } as never);
    vi.mocked(newQuoteRepository.findWithDetails).mockResolvedValue({ id: "q1", sales_price: "100", adult: 1, child: 0 } as never);
  });

  it("marks the quote accepted by the user after the scope check and returns the enriched row", async () => {
    const result = await newQuoteService.setAccepted("q1", true, "u1", TRUSTED);

    expect(newQuoteRepository.quoteInScopeForWrite).toHaveBeenCalledWith("q1", TRUSTED);
    expect(newQuoteRepository.setAccepted).toHaveBeenCalledWith("q1", true, "u1");
    expect(result).toMatchObject({ ...detail, total_price: "100.00" });
  });

  it("keeps the first stamp when the quote is already accepted", async () => {
    vi.mocked(newQuoteRepository.findById).mockResolvedValue({ id: "q1", isFreeQuote: false, accepted_at: new Date(), accepted_by: "first" } as never);
    await newQuoteService.setAccepted("q1", true, "second", TRUSTED);
    expect(newQuoteRepository.setAccepted).not.toHaveBeenCalled();
  });

  it("clears the mark when accepted is false, even if already accepted", async () => {
    vi.mocked(newQuoteRepository.findById).mockResolvedValue({ id: "q1", isFreeQuote: false, accepted_at: new Date() } as never);
    await newQuoteService.setAccepted("q1", false, "u1", TRUSTED);
    expect(newQuoteRepository.setAccepted).toHaveBeenCalledWith("q1", false, "u1");
  });

  it("refuses free quotes with a 400", async () => {
    vi.mocked(newQuoteRepository.findById).mockResolvedValue({ id: "q1", isFreeQuote: true } as never);
    await expect(newQuoteService.setAccepted("q1", true, "u1", TRUSTED)).rejects.toMatchObject({ statusCode: 400 });
    expect(newQuoteRepository.setAccepted).not.toHaveBeenCalled();
  });

  it("404s and never writes when the quote is out of scope", async () => {
    vi.mocked(newQuoteRepository.quoteInScopeForWrite).mockResolvedValue(false as never);
    vi.mocked(newQuoteRepository.quoteInScope).mockResolvedValue(false as never);
    await expect(newQuoteService.setAccepted("q1", true, "u1", TRUSTED)).rejects.toMatchObject({ statusCode: 404 });
    expect(newQuoteRepository.setAccepted).not.toHaveBeenCalled();
  });

  it("404s when the update matched no row (deleted quote)", async () => {
    vi.mocked(newQuoteRepository.setAccepted).mockResolvedValue(undefined as never);
    await expect(newQuoteService.setAccepted("q1", true, "u1", TRUSTED)).rejects.toMatchObject({ statusCode: 404 });
  });
});

describe("newQuoteService.deleteQuote", () => {
  it("throws 404 when the quote does not exist", async () => {
    vi.mocked(newQuoteRepository.findById).mockResolvedValue(undefined as never);

    await expect(newQuoteService.deleteQuote("q1", TRUSTED)).rejects.toMatchObject({ statusCode: 404 });
    expect(newQuoteRepository.remove).not.toHaveBeenCalled();
  });

  it("removes the quote when it exists", async () => {
    vi.mocked(newQuoteRepository.findById).mockResolvedValue({ id: "q1" } as never);

    await newQuoteService.deleteQuote("q1", TRUSTED);

    expect(newQuoteRepository.remove).toHaveBeenCalledWith("q1");
  });

  it("closes out the quote's open tasks when deleted", async () => {
    vi.mocked(newQuoteRepository.findById).mockResolvedValue({ id: "q1" } as never);

    await newQuoteService.deleteQuote("q1", TRUSTED);

    expect(taskService.completeByEntity).toHaveBeenCalledWith("quote", "q1");
  });

  it("still deletes the quote when completing its tasks fails", async () => {
    vi.mocked(newQuoteRepository.findById).mockResolvedValue({ id: "q1" } as never);
    vi.mocked(taskService.completeByEntity).mockRejectedValueOnce(new Error("boom") as never);

    await expect(newQuoteService.deleteQuote("q1", TRUSTED)).resolves.not.toThrow();
    expect(newQuoteRepository.remove).toHaveBeenCalledWith("q1");
  });

  describe("primary-with-siblings guard", () => {
    it("deletes a primary quote with no live siblings cleanly, no prompt needed", async () => {
      vi.mocked(newQuoteRepository.findById).mockResolvedValue({
        id: "q1", transaction_id: "t1", isQuoteCopy: false,
      } as never);
      vi.mocked(newQuoteRepository.countActiveSiblings).mockResolvedValue(0 as never);

      await newQuoteService.deleteQuote("q1", TRUSTED);

      expect(newQuoteRepository.remove).toHaveBeenCalledWith("q1");
      expect(newQuoteRepository.promoteSiblingAndRemove).not.toHaveBeenCalled();
    });

    it("throws 400 when deleting a primary with siblings and no newPrimaryQuoteId", async () => {
      vi.mocked(newQuoteRepository.findById).mockResolvedValue({
        id: "q1", transaction_id: "t1", isQuoteCopy: false,
      } as never);
      vi.mocked(newQuoteRepository.countActiveSiblings).mockResolvedValue(1 as never);

      await expect(newQuoteService.deleteQuote("q1", TRUSTED)).rejects.toMatchObject({
        statusCode: 400,
        message: "NEW_PRIMARY_REQUIRED",
      });
      expect(newQuoteRepository.remove).not.toHaveBeenCalled();
      expect(newQuoteRepository.promoteSiblingAndRemove).not.toHaveBeenCalled();
    });

    it("promotes the chosen sibling and removes the old primary when a valid newPrimaryQuoteId is given", async () => {
      vi.mocked(newQuoteRepository.findById)
        .mockResolvedValueOnce({ id: "q1", transaction_id: "t1", isQuoteCopy: false } as never) // target
        .mockResolvedValueOnce({ id: "q2", transaction_id: "t1", isQuoteCopy: true, quote_status: "quoted" } as never); // candidate
      vi.mocked(newQuoteRepository.countActiveSiblings).mockResolvedValue(1 as never);

      await newQuoteService.deleteQuote("q1", TRUSTED, "q2");

      expect(newQuoteRepository.promoteSiblingAndRemove).toHaveBeenCalledWith("q2", "q1", expect.any(Date));
      expect(newQuoteRepository.remove).not.toHaveBeenCalled();
    });

    it("rejects a newPrimaryQuoteId that belongs to a different transaction", async () => {
      vi.mocked(newQuoteRepository.findById)
        .mockResolvedValueOnce({ id: "q1", transaction_id: "t1", isQuoteCopy: false } as never)
        .mockResolvedValueOnce({ id: "q9", transaction_id: "t-other", isQuoteCopy: true, quote_status: "quoted" } as never);
      vi.mocked(newQuoteRepository.countActiveSiblings).mockResolvedValue(1 as never);

      await expect(newQuoteService.deleteQuote("q1", TRUSTED, "q9")).rejects.toMatchObject({
        statusCode: 400,
        message: "INVALID_NEW_PRIMARY",
      });
      expect(newQuoteRepository.promoteSiblingAndRemove).not.toHaveBeenCalled();
      expect(newQuoteRepository.remove).not.toHaveBeenCalled();
    });

    it("rejects a newPrimaryQuoteId that is soft-deleted", async () => {
      vi.mocked(newQuoteRepository.findById)
        .mockResolvedValueOnce({ id: "q1", transaction_id: "t1", isQuoteCopy: false } as never)
        .mockResolvedValueOnce({
          id: "q2", transaction_id: "t1", isQuoteCopy: true, quote_status: "quoted", deleted_at: new Date(),
        } as never);
      vi.mocked(newQuoteRepository.countActiveSiblings).mockResolvedValue(1 as never);

      await expect(newQuoteService.deleteQuote("q1", TRUSTED, "q2")).rejects.toMatchObject({
        statusCode: 400,
        message: "INVALID_NEW_PRIMARY",
      });
      expect(newQuoteRepository.promoteSiblingAndRemove).not.toHaveBeenCalled();
      expect(newQuoteRepository.remove).not.toHaveBeenCalled();
    });

    it("deletes a non-primary copy without triggering the guard", async () => {
      vi.mocked(newQuoteRepository.findById).mockResolvedValue({
        id: "q2", transaction_id: "t1", isQuoteCopy: true,
      } as never);

      await newQuoteService.deleteQuote("q2", TRUSTED);

      expect(newQuoteRepository.countActiveSiblings).not.toHaveBeenCalled();
      expect(newQuoteRepository.remove).toHaveBeenCalledWith("q2");
      expect(newQuoteRepository.promoteSiblingAndRemove).not.toHaveBeenCalled();
    });
  });
});

describe("newQuoteService.createQuote — auto free social copy", () => {
  // createFreeSocialCopy is fire-and-forget from createQuote — wait for its
  // microtask chain rather than the awaited createQuote call.
  const flush = () => new Promise((r) => setTimeout(r, 0));

  it("excludes the source's discount/service_charge from the free copy and recomputes price_per_person from the undiscounted figures", async () => {
    vi.mocked(transactionRepository.findById).mockResolvedValue({ id: "t1", org_id: null, status: "on_quote", is_test: false } as never);
    vi.mocked(newQuoteRepository.create)
      .mockResolvedValueOnce({ id: "q1" } as never) // primary quote
      .mockResolvedValueOnce({ id: "freeQ1" } as never); // auto-generated free copy
    vi.mocked(transactionRepository.create).mockResolvedValue({ id: "freeTxn1" } as never);

    await newQuoteService.createQuote(
      {
        transaction_id: "t1", isFreeQuote: false, sales_price: "600", adult: 2, child: 0,
        discounts: "100", service_charge: "50", price_per_person: "275.00",
      } as never,
      TRUSTED,
    );
    await flush();

    // The primary (non-free) quote keeps its own discount/service charge and
    // the caller-supplied price_per_person untouched.
    expect(vi.mocked(newQuoteRepository.create).mock.calls[0][0]).toMatchObject({
      discounts: "100", service_charge: "50", price_per_person: "275.00",
    });
    // The free copy excludes both and recomputes price_per_person from the
    // undiscounted sales price — not the inherited 275.00.
    expect(vi.mocked(newQuoteRepository.create).mock.calls[1][0]).toMatchObject({
      isFreeQuote: true,
      discounts: null,
      service_charge: null,
      price_per_person: "300.00", // 600 / 2
    });
  });
});

describe("newQuoteService.createQuote — enquiry → quote conversion", () => {
  it("flips the transaction to on_quote and closes the enquiry's tasks", async () => {
    vi.mocked(transactionRepository.findById).mockResolvedValue({ id: "t1", org_id: null, status: "on_enquiry" } as never);
    vi.mocked(newQuoteRepository.create).mockResolvedValue({ id: "q1" } as never);
    vi.mocked(enquiryTableRepository.findByTransactionId).mockResolvedValue({ id: "enq1" } as never);

    await newQuoteService.createQuote(
      { transaction_id: "t1", isFreeQuote: true, sales_price: "600", adult: 2 } as never,
      TRUSTED,
    );

    expect(transactionRepository.update).toHaveBeenCalledWith("t1", { status: "on_quote" });
    expect(taskService.completeByEntity).toHaveBeenCalledWith("enquiry", "enq1");
  });

  it("leaves an already-booked transaction's status alone", async () => {
    vi.mocked(transactionRepository.findById).mockResolvedValue({ id: "t1", org_id: null, status: "on_booking" } as never);
    vi.mocked(newQuoteRepository.create).mockResolvedValue({ id: "q1" } as never);

    await newQuoteService.createQuote(
      { transaction_id: "t1", isFreeQuote: true, sales_price: "600", adult: 2 } as never,
      TRUSTED,
    );

    expect(transactionRepository.update).not.toHaveBeenCalled();
  });
});

describe("newQuoteService.updateQuote — revive from lost", () => {
  it("reactivates the quote and transaction when moving off lost (no lost siblings)", async () => {
    vi.mocked(newQuoteRepository.findById).mockResolvedValue({
      id: "q1",
      quote_status: "lost",
      transaction_id: "t1",
    } as never);
    vi.mocked(newQuoteRepository.update).mockResolvedValue({ id: "q1", transaction_id: "t1", quote_status: "quoted" } as never);
    vi.mocked(newQuoteRepository.findLostSiblings).mockResolvedValue([] as never);
    vi.mocked(newQuoteRepository.findWithDetails).mockResolvedValue({ id: "q1" } as never);

    await newQuoteService.updateQuote("q1", { quote_status: "quoted" } as never, TRUSTED);

    // quote reactivated (is_active: true, no date_expiry bump)
    const reviveCall = vi.mocked(newQuoteRepository.update).mock.calls.find((c) => (c[1] as Record<string, unknown>).is_active === true);
    expect(reviveCall).toBeDefined();
    expect((reviveCall![1] as Record<string, unknown>).date_expiry).toBeUndefined();
    // transaction reactivated because no sibling is still lost
    expect(transactionRepository.update).toHaveBeenCalledWith("t1", { is_active: true });
  });

  it("keeps the transaction inactive when a sibling quote is still lost", async () => {
    vi.mocked(newQuoteRepository.findById).mockResolvedValue({
      id: "q1",
      quote_status: "lost",
      transaction_id: "t1",
    } as never);
    vi.mocked(newQuoteRepository.update).mockResolvedValue({ id: "q1", transaction_id: "t1", quote_status: "quoted" } as never);
    vi.mocked(newQuoteRepository.findLostSiblings).mockResolvedValue([{ id: "q2" }] as never);
    vi.mocked(newQuoteRepository.findWithDetails).mockResolvedValue({ id: "q1" } as never);

    await newQuoteService.updateQuote("q1", { quote_status: "quoted" } as never, TRUSTED);

    expect(transactionRepository.update).not.toHaveBeenCalledWith("t1", { is_active: true });
  });
});

describe("newQuoteService.duplicateQuote", () => {
  it("a source gallery holding a legacy url still duplicates: the bad url is skipped and reported", async () => {
    vi.mocked(transactionRepository.findById).mockResolvedValue({ id: "t1", org_id: null, status: "on_quote", is_test: true } as never);
    vi.mocked(newQuoteRepository.findById).mockResolvedValue({ id: "src", transaction_id: "t1" } as never);
    vi.mocked(quoteImageRepository.getByQuoteId).mockResolvedValue([{ url: "https://cdn.test/ok.jpg" }, { url: "//cdn.test/legacy.jpg" }, { url: null }] as never);
    vi.mocked(newQuoteRepository.findWithDetails).mockResolvedValue(null as never);
    vi.mocked(newQuoteRepository.create).mockResolvedValue({ id: "newQ" } as never);

    const copy = await newQuoteService.duplicateQuote("src", {} as never, TRUSTED);

    expect(quoteImageRepository.addImages).toHaveBeenCalledWith("newQ", ["https://cdn.test/ok.jpg"]);
    expect(copy.skippedImageUrls).toEqual(["//cdn.test/legacy.jpg"]);
  });

  it("copies the source quote (caller images win, flagging isQuoteCopy) and clones child ages", async () => {
    vi.mocked(newQuoteRepository.findById).mockResolvedValue({
      id: "src",
      transaction_id: "t1",
      sales_price: "500",
      adult: 2,
      quote_type: "package",
    } as never);
    vi.mocked(quoteImageRepository.getByQuoteId).mockResolvedValue([{ url: "img1" }] as never);
    vi.mocked(newQuoteRepository.findWithDetails).mockResolvedValue({
      transfers: [], carHires: [], attractionTickets: [], loungePasses: [], airportParkings: [], accommodations: [],
      passengers: [{ type: "child", age: 5 }],
      tags: ["tagA"],
    } as never);
    const createSpy = vi.spyOn(newQuoteService, "createQuote").mockResolvedValue({ id: "newQ" } as never);

    try {
      await newQuoteService.duplicateQuote("src", { images: ["img2"] } as never, TRUSTED);

      const payload = createSpy.mock.calls[0][0] as Record<string, unknown>;
      expect(payload).toMatchObject({ transaction_id: "t1", isQuoteCopy: true, tags: ["tagA"] });
      // The dialog seeds the form with the source's images, so the submitted
      // list is the final gallery — the source's images are NOT merged back in.
      expect(payload.images).toEqual(["img2"]);
      // the source's child ages are cloned onto the new quote
      expect(newQuoteRepository.replaceChildPassengers).toHaveBeenCalledWith("newQ", "quote", [5]);
    } finally {
      createSpy.mockRestore();
    }
  });

  it("does not carry the sent / accepted state of the source onto the copy", async () => {
    vi.mocked(newQuoteRepository.findById).mockResolvedValue({
      id: "src", transaction_id: "t1", sales_price: "500",
      quote_sent_at: new Date(), quote_sent_via: "link", accepted_at: new Date(), accepted_by: "u1",
    } as never);
    vi.mocked(quoteImageRepository.getByQuoteId).mockResolvedValue([] as never);
    vi.mocked(newQuoteRepository.findWithDetails).mockResolvedValue({
      transfers: [], carHires: [], attractionTickets: [], loungePasses: [], airportParkings: [], accommodations: [],
      passengers: [], tags: [],
    } as never);
    const createSpy = vi.spyOn(newQuoteService, "createQuote").mockResolvedValue({ id: "newQ" } as never);

    try {
      await newQuoteService.duplicateQuote("src", {} as never, TRUSTED);

      const payload = createSpy.mock.calls[0][0] as Record<string, unknown>;
      expect(payload).toMatchObject({ sales_price: "500" });
      for (const key of ["quote_sent_at", "quote_sent_via", "accepted_at", "accepted_by"]) {
        expect(payload).not.toHaveProperty(key);
      }
    } finally {
      createSpy.mockRestore();
    }
  });

  it("clones the source's images when the caller sends no images field", async () => {
    vi.mocked(newQuoteRepository.findById).mockResolvedValue({ id: "src", transaction_id: "t1" } as never);
    vi.mocked(quoteImageRepository.getByQuoteId).mockResolvedValue([{ url: "img1" }] as never);
    vi.mocked(newQuoteRepository.findWithDetails).mockResolvedValue({
      transfers: [], carHires: [], attractionTickets: [], loungePasses: [], airportParkings: [], accommodations: [],
      passengers: [],
      tags: [],
    } as never);
    const createSpy = vi.spyOn(newQuoteService, "createQuote").mockResolvedValue({ id: "newQ" } as never);

    try {
      await newQuoteService.duplicateQuote("src", {} as never, TRUSTED);

      const payload = createSpy.mock.calls[0][0] as Record<string, unknown>;
      expect(payload.images).toEqual(["img1"]);
    } finally {
      createSpy.mockRestore();
    }
  });

  it("removes all images when the caller sends an empty images array", async () => {
    vi.mocked(newQuoteRepository.findById).mockResolvedValue({ id: "src", transaction_id: "t1" } as never);
    vi.mocked(quoteImageRepository.getByQuoteId).mockResolvedValue([{ url: "img1" }] as never);
    vi.mocked(newQuoteRepository.findWithDetails).mockResolvedValue({
      transfers: [], carHires: [], attractionTickets: [], loungePasses: [], airportParkings: [], accommodations: [],
      passengers: [],
      tags: [],
    } as never);
    const createSpy = vi.spyOn(newQuoteService, "createQuote").mockResolvedValue({ id: "newQ" } as never);

    try {
      await newQuoteService.duplicateQuote("src", { images: [] } as never, TRUSTED);

      const payload = createSpy.mock.calls[0][0] as Record<string, unknown>;
      expect(payload.images).toEqual([]);
    } finally {
      createSpy.mockRestore();
    }
  });

  it("prefers caller-supplied tags over the source's", async () => {
    vi.mocked(newQuoteRepository.findById).mockResolvedValue({ id: "src", transaction_id: "t1" } as never);
    vi.mocked(quoteImageRepository.getByQuoteId).mockResolvedValue([] as never);
    vi.mocked(newQuoteRepository.findWithDetails).mockResolvedValue({
      transfers: [], carHires: [], attractionTickets: [], loungePasses: [], airportParkings: [], accommodations: [],
      passengers: [],
      tags: ["fromSource"],
    } as never);
    const createSpy = vi.spyOn(newQuoteService, "createQuote").mockResolvedValue({ id: "newQ" } as never);

    try {
      await newQuoteService.duplicateQuote("src", { tags: ["edited"] } as never, TRUSTED);

      const payload = createSpy.mock.calls[0][0] as Record<string, unknown>;
      expect(payload.tags).toEqual(["edited"]);
    } finally {
      createSpy.mockRestore();
    }
  });

  it("throws 404 when the source quote does not exist", async () => {
    vi.mocked(newQuoteRepository.findById).mockResolvedValue(undefined as never);

    await expect(newQuoteService.duplicateQuote("missing", {} as never, TRUSTED)).rejects.toMatchObject({
      statusCode: 404,
    });
  });
});


// The quote vector store has two writers — this one and the backfill script —
// and they had drifted: the backfill required six conditions, this path checked
// isFreeQuote alone. So the live store accumulated rows a rebuild would never
// reproduce, and nothing but a HARD delete ever removed one.
describe("newQuoteService — free-quote embedding lifecycle", () => {
  // The embedding sync is deliberately fire-and-forget, so the assertions have
  // to wait for its microtask chain rather than the awaited call.
  const flush = () => new Promise((r) => setTimeout(r, 0));

  function freeQuoteUpdate() {
    vi.mocked(newQuoteRepository.findById).mockResolvedValue({
      id: "q1", transaction_id: "t1", quote_status: "quoted", isFreeQuote: true,
    } as never);
    // `q` in updateQuote is the UPDATE's return value, not findById's.
    vi.mocked(newQuoteRepository.update).mockResolvedValue({
      id: "q1", transaction_id: "t1", quote_status: "quoted", isFreeQuote: true,
    } as never);
    vi.mocked(newQuoteRepository.findWithDetails).mockResolvedValue({ id: "q1", isFreeQuote: true } as never);
    vi.mocked(transactionRepository.findById).mockResolvedValue({ id: "t1", org_id: "org-1" } as never);
  }

  it("embeds a free quote that still qualifies", async () => {
    freeQuoteUpdate();
    vi.mocked(newQuoteRepository.isEmbeddableFreeQuote).mockResolvedValue(true as never);

    await newQuoteService.updateQuote("q1", { sales_price: "1000" } as never, TRUSTED);
    await flush();

    expect(aiEmbeddingsService.syncSource).toHaveBeenCalled();
    expect(aiEmbeddingsService.removeSourceById).not.toHaveBeenCalled();
  });

  it("REMOVES the embedding when the quote no longer qualifies, rather than skipping", async () => {
    // Deactivated, soft-deleted, moved onto a test transaction, or flagged
    // not_for_social — all of these now retract the embedding. Skipping is why
    // a deactivated free quote stayed retrievable by the AI indefinitely.
    freeQuoteUpdate();
    vi.mocked(newQuoteRepository.isEmbeddableFreeQuote).mockResolvedValue(false as never);

    await newQuoteService.updateQuote("q1", { sales_price: "1000" } as never, TRUSTED);
    await flush();

    expect(aiEmbeddingsService.removeSourceById).toHaveBeenCalledWith("quote", "q1");
    expect(aiEmbeddingsService.syncSource).not.toHaveBeenCalled();
  });

  it("asks the shared predicate, never isFreeQuote alone", async () => {
    freeQuoteUpdate();
    vi.mocked(newQuoteRepository.isEmbeddableFreeQuote).mockResolvedValue(true as never);

    await newQuoteService.updateQuote("q1", { sales_price: "1000" } as never, TRUSTED);
    await flush();

    expect(newQuoteRepository.isEmbeddableFreeQuote).toHaveBeenCalledWith("q1");
  });
});

describe("newQuoteService — free-quote social status", () => {
  it("forwards socialStatus as the last repository argument", async () => {
    vi.mocked(newQuoteRepository.findFreeQuotesPaginated).mockResolvedValue([] as never);

    await newQuoteService.listFreeQuotesPaginated(0, 12, false, "none", "", "", "", TRUSTED, false, false, "all", [], "draft");

    const args = vi.mocked(newQuoteRepository.findFreeQuotesPaginated).mock.calls[0];
    expect(args[12]).toBe("draft");
    expect(args[7]).toBe(TRUSTED);
  });

  it("leaves socialStatus undefined when not supplied (existing callers unchanged)", async () => {
    vi.mocked(newQuoteRepository.findFreeQuotesPaginated).mockResolvedValue([] as never);

    await newQuoteService.listFreeQuotesPaginated(0, 12, false, "none", "", "", "", TRUSTED);

    expect(vi.mocked(newQuoteRepository.findFreeQuotesPaginated).mock.calls[0][12]).toBeUndefined();
  });

  it("getFreeQuoteStatusCounts passes search, tags and scope to the repository and returns its counts", async () => {
    const counts = { total: 10, not_generated: 4, draft: 3, scheduled: 2, posted: 1 };
    vi.mocked(newQuoteRepository.countFreeQuotesBySocialStatus).mockResolvedValue(counts as never);

    const result = await newQuoteService.getFreeQuoteStatusCounts("rome", ["Summer"], TRUSTED);

    expect(newQuoteRepository.countFreeQuotesBySocialStatus).toHaveBeenCalledWith("rome", ["Summer"], TRUSTED);
    expect(result).toEqual(counts);
  });
});

describe("newQuoteService.getRecentClientEngagement", () => {
  const scopeFor = (orgRole: string) => ({ orgId: "o1", orgRole, userId: "u1" }) as never;

  beforeEach(() => {
    vi.mocked(newQuoteRepository.findRecentClientEngagement).mockResolvedValue([] as never);
  });

  it("returns the repository rows untouched, including the booked flag", async () => {
    const rows = [{ quoteId: "q1", booked: true }, { quoteId: "q2", booked: false }];
    vi.mocked(newQuoteRepository.findRecentClientEngagement).mockResolvedValue(rows as never);
    await expect(newQuoteService.getRecentClientEngagement(scopeFor("agent"), 10)).resolves.toEqual(rows);
  });

  it("without params: agents are limited to themselves, managers/admins stay org-wide (unchanged)", async () => {
    await newQuoteService.getRecentClientEngagement(scopeFor("agent"), 10);
    expect(newQuoteRepository.findRecentClientEngagement).toHaveBeenLastCalledWith({
      scope: scopeFor("agent"), userId: "u1", limit: 10, viewedFrom: undefined, viewedBefore: undefined,
    });

    for (const role of ["org_admin", "branch_manager", "platform_admin"]) {
      await newQuoteService.getRecentClientEngagement(scopeFor(role), 10);
      expect(vi.mocked(newQuoteRepository.findRecentClientEngagement).mock.lastCall?.[0].userId).toBeNull();
    }
  });

  it("mine=true forces the scope user for every role", async () => {
    for (const role of ["agent", "org_admin", "branch_manager", "platform_admin"]) {
      await newQuoteService.getRecentClientEngagement(scopeFor(role), 10, { mine: true });
      expect(vi.mocked(newQuoteRepository.findRecentClientEngagement).mock.lastCall?.[0].userId).toBe("u1");
    }
  });

  it("hands the caller's full scope to the repository (org, shop pin and partition live there)", async () => {
    for (const role of ["platform_admin", "agent", "branch_manager", "org_admin"]) {
      const scope = scopeFor(role);
      await newQuoteService.getRecentClientEngagement(scope, 10, { mine: true });
      expect(vi.mocked(newQuoteRepository.findRecentClientEngagement).mock.lastCall?.[0].scope).toBe(scope);
    }
  });

  it("passes London-day period bounds to the repository", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-10-16T12:00:00Z")); // Fri 13:00 BST
    try {
      const bounds = async (period: "today" | "yesterday" | "week" | "all") => {
        await newQuoteService.getRecentClientEngagement(scopeFor("agent"), 10, { period });
        const arg = vi.mocked(newQuoteRepository.findRecentClientEngagement).mock.lastCall?.[0];
        return [arg?.viewedFrom?.toISOString(), arg?.viewedBefore?.toISOString()];
      };
      expect(await bounds("today")).toEqual(["2026-10-15T23:00:00.000Z", undefined]);
      expect(await bounds("yesterday")).toEqual(["2026-10-14T23:00:00.000Z", "2026-10-15T23:00:00.000Z"]);
      expect(await bounds("week")).toEqual(["2026-10-11T23:00:00.000Z", undefined]);
      expect(await bounds("all")).toEqual([undefined, undefined]);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("newQuoteService.getRecentClientEngagement - mine without a user", () => {
  it("throws 401 instead of widening to org-wide", async () => {
    const scope = { orgId: "o1", orgRole: "org_admin" } as never;
    await expect(newQuoteService.getRecentClientEngagement(scope, 10, { mine: true })).rejects.toMatchObject({ statusCode: 401 });
    expect(newQuoteRepository.findRecentClientEngagement).not.toHaveBeenCalled();
  });
});

describe("newQuoteService - operator must be in the org's list", () => {
  const ORG = { orgId: "o1", orgRole: "org_admin" } as never;
  const OP_A = "11111111-1111-4111-8111-111111111111";
  const OP_B = "22222222-2222-4222-8222-222222222222";
  const linked = vi.mocked(orgTourOperatorRepository.findLinkedOperatorIds);

  beforeEach(() => {
    linked.mockReset();
    linked.mockImplementation(async (_org, ids) => ids.filter((id) => id === OP_A));
    vi.mocked(transactionRepository.findById).mockResolvedValue({ id: "t1", org_id: "o1" } as never);
    vi.mocked(newQuoteRepository.create).mockResolvedValue({ id: "q1" } as never);
    vi.mocked(newQuoteRepository.findTourOperatorIds).mockResolvedValue([]);
  });

  it("createQuote accepts linked operators and checks main and line items together", async () => {
    await newQuoteService.createQuote({ transaction_id: "t1", main_tour_operator_id: OP_A, transfers: [{ tour_operator_id: OP_A }] } as never, ORG);
    expect(linked).toHaveBeenCalledWith("o1", [OP_A]);
  });

  it("createQuote rejects an unlinked line-item operator before writing", async () => {
    await expect(
      newQuoteService.createQuote({ transaction_id: "t1", main_tour_operator_id: OP_A, transfers: [{ tour_operator_id: OP_B }] } as never, ORG),
    ).rejects.toMatchObject({ statusCode: 400, message: "Tour operator is not in your list" });
    expect(newQuoteRepository.create).not.toHaveBeenCalled();
  });

  it("a trusted call or a payload without operators is not checked", async () => {
    await newQuoteService.createQuote({ transaction_id: "t1", main_tour_operator_id: OP_B } as never, TRUSTED);
    await newQuoteService.createQuote({ transaction_id: "t1" } as never, ORG);
    expect(linked).not.toHaveBeenCalled();
  });

  it("updateQuote exempts operators already on the quote but rejects a new unlinked one", async () => {
    vi.mocked(newQuoteRepository.findById).mockResolvedValue({ id: "q1" } as never);
    vi.mocked(newQuoteRepository.update).mockResolvedValue({ id: "q1" } as never);
    vi.mocked(newQuoteRepository.findTourOperatorIds).mockResolvedValue([OP_B]);
    await newQuoteService.updateQuote("q1", { main_tour_operator_id: OP_B } as never, ORG);
    expect(linked).not.toHaveBeenCalled();
    vi.mocked(newQuoteRepository.findTourOperatorIds).mockResolvedValue([]);
    await expect(newQuoteService.updateQuote("q1", { main_tour_operator_id: OP_B } as never, ORG)).rejects.toMatchObject({ statusCode: 400 });
  });

  it("updateQuote looks nothing up when no operator is sent", async () => {
    vi.mocked(newQuoteRepository.findById).mockResolvedValue({ id: "q1" } as never);
    vi.mocked(newQuoteRepository.update).mockResolvedValue({ id: "q1" } as never);
    await newQuoteService.updateQuote("q1", { sales_price: "100" } as never, ORG);
    expect(newQuoteRepository.findTourOperatorIds).not.toHaveBeenCalled();
  });

  it("updateFlight exempts the operator already on the flight line", async () => {
    vi.mocked(newQuoteRepository.findChildQuoteId).mockResolvedValue("q1");
    vi.mocked(newQuoteRepository.findFlightTourOperatorId).mockResolvedValue(OP_B);
    vi.mocked(newQuoteRepository.updateFlight).mockResolvedValue({ id: "f1" } as never);
    await newQuoteService.updateFlight("q1", "f1", { tour_operator_id: OP_B } as never, ORG);
    expect(linked).not.toHaveBeenCalled();
  });

  describe("copy to client (createQuote with sourceQuoteId)", () => {
    beforeEach(() => {
      vi.mocked(newQuoteRepository.findTourOperatorIds).mockResolvedValue([OP_B]);
    });

    it("keeps the source quote's unlinked operator allowed", async () => {
      await newQuoteService.createQuote({ transaction_id: "t1", main_tour_operator_id: OP_B } as never, ORG, { sourceQuoteId: "src" });
      expect(newQuoteRepository.findTourOperatorIds).toHaveBeenCalledWith("src");
      expect(newQuoteRepository.create).toHaveBeenCalled();
    });

    it("still rejects an unlinked operator that is not on the source", async () => {
      const OP_C = "33333333-3333-4333-8333-333333333333";
      await expect(
        newQuoteService.createQuote({ transaction_id: "t1", main_tour_operator_id: OP_C } as never, ORG, { sourceQuoteId: "src" }),
      ).rejects.toMatchObject({ statusCode: 400 });
    });

    it("404s when the source quote is outside the caller's scope", async () => {
      vi.mocked(newQuoteRepository.quoteInScope).mockResolvedValue(false as never);
      await expect(
        newQuoteService.createQuote({ transaction_id: "t1", main_tour_operator_id: OP_B } as never, ORG, { sourceQuoteId: "other-org" }),
      ).rejects.toMatchObject({ statusCode: 404 });
      expect(newQuoteRepository.create).not.toHaveBeenCalled();
    });
  });

  describe("duplicateQuote is exempt for the source's own operators", () => {
    beforeEach(() => {
      vi.mocked(newQuoteRepository.findById).mockResolvedValue({ id: "src", transaction_id: "t1", main_tour_operator_id: OP_B } as never);
      vi.mocked(quoteImageRepository.getByQuoteId).mockResolvedValue([] as never);
      vi.mocked(newQuoteRepository.findWithDetails).mockResolvedValue({
        transfers: [{ tour_operator_id: OP_B }], carHires: [], attractionTickets: [], loungePasses: [], airportParkings: [], accommodations: [], tags: [], passengers: [],
      } as never);
      vi.mocked(newQuoteRepository.findTourOperatorIds).mockResolvedValue([OP_B]);
    });

    it("succeeds when the source quote's operator is no longer in the agency's list", async () => {
      const out = await newQuoteService.duplicateQuote("src", {} as never, ORG);
      expect(out).toMatchObject({ id: "q1" });
      expect(newQuoteRepository.create).toHaveBeenCalled();
      expect(linked).not.toHaveBeenCalled();
    });

    it("still rejects a NEW unlinked operator supplied by the caller", async () => {
      vi.mocked(newQuoteRepository.findTourOperatorIds).mockResolvedValue([OP_B]);
      const OP_C = "33333333-3333-4333-8333-333333333333";
      await expect(newQuoteService.duplicateQuote("src", { main_tour_operator_id: OP_C } as never, ORG)).rejects.toMatchObject({ statusCode: 400 });
      expect(newQuoteRepository.create).not.toHaveBeenCalled();
    });
  });
});

describe("newQuoteService.detachQuoteTag", () => {
  it("detaches the tag from this quote after the scope check", async () => {
    await newQuoteService.detachQuoteTag("q1", "tag1", TRUSTED);
    expect(newQuoteRepository.quoteInScopeForWrite).toHaveBeenCalledWith("q1", TRUSTED);
    expect(tagService.detachQuoteTag).toHaveBeenCalledWith("q1", "tag1");
  });

  it("is a 404 for a quote outside the caller scope and never touches the tag", async () => {
    vi.mocked(newQuoteRepository.quoteInScopeForWrite).mockResolvedValue(false as never);
    vi.mocked(newQuoteRepository.quoteInScope).mockResolvedValue(false as never);
    await expect(newQuoteService.detachQuoteTag("q1", "tag1", TRUSTED)).rejects.toMatchObject({ statusCode: 404 });
    expect(tagService.detachQuoteTag).not.toHaveBeenCalled();
  });
});

// Owner decision: agents and branch managers cannot change another shop's quotes. Every quote write is
// checked against the write scope (shop-pinned), never the org-wide read scope.
describe("newQuoteService - writes use the shop-pinned write scope", () => {
  const AGENT = { orgId: "org1", branchId: "b1", orgRole: "agent", orgRoles: ["agent"], userId: "u1", branchType: "shop", ownsHomeworkerBranch: false } as never;

  const writes: Array<[string, () => Promise<unknown>]> = [
    ["updateQuote", () => newQuoteService.updateQuote("q1", { title: "x" } as never, AGENT)],
    ["deleteQuote", () => newQuoteService.deleteQuote("q1", AGENT)],
    ["setPrimaryQuote", () => newQuoteService.setPrimaryQuote("q1", AGENT)],
    ["setAccepted", () => newQuoteService.setAccepted("q1", true, "u1", AGENT)],
    ["duplicateQuote", () => newQuoteService.duplicateQuote("q1", {}, AGENT)],
    ["createQuote on a deal", () => newQuoteService.createQuote({ transaction_id: "t1" } as never, AGENT)],
    ["addFlight", () => newQuoteService.addFlight("q1", {} as never, AGENT)],
    ["addAccommodation", () => newQuoteService.addAccommodation("q1", {} as never, AGENT)],
    ["addTransfer", () => newQuoteService.addTransfer("q1", {} as never, AGENT)],
    ["addPassenger", () => newQuoteService.addPassenger("q1", {} as never, AGENT)],
    ["updateQuoteTags", () => newQuoteService.updateQuoteTags("q1", [], AGENT)],
  ];

  for (const [name, call] of writes) {
    it(`${name} is a 403 'This deal belongs to another shop' when the deal is outside the caller's write scope, even though it is readable org-wide`, async () => {
      vi.mocked(newQuoteRepository.quoteInScope).mockResolvedValue(true as never); // the org-wide read scope would allow it
      vi.mocked(newQuoteRepository.transactionInScope).mockResolvedValue(true as never);
      vi.mocked(newQuoteRepository.quoteInScopeForWrite).mockResolvedValue(false as never);
      vi.mocked(newQuoteRepository.transactionInScopeForWrite).mockResolvedValue(false as never);
      await expect(call()).rejects.toMatchObject({ statusCode: 403, message: "This deal belongs to another shop" });
      expect(newQuoteRepository.create).not.toHaveBeenCalled();
      expect(newQuoteRepository.update).not.toHaveBeenCalled();
      expect(newQuoteRepository.remove).not.toHaveBeenCalled();
      expect(newQuoteRepository.addFlight).not.toHaveBeenCalled();
    });
  }

  it("reads still use the org-wide record scope", async () => {
    vi.mocked(newQuoteRepository.findById).mockResolvedValue({ id: "q1" } as never);
    await newQuoteService.getQuoteById("q1", AGENT);
    expect(newQuoteRepository.quoteInScope).toHaveBeenCalledWith("q1", AGENT);
    expect(newQuoteRepository.quoteInScopeForWrite).not.toHaveBeenCalled();
  });
});

describe("newQuoteService - quote children are reachable only through their own quote", () => {
  const AGENT = { orgId: "org1", branchId: "b1", orgRole: "agent", orgRoles: ["agent"], userId: "u1", branchType: "shop", ownsHomeworkerBranch: false } as never;

  it("updateFlight edits a flight addressed through its own quote", async () => {
    vi.mocked(newQuoteRepository.findChildQuoteId).mockResolvedValue("q1" as never);
    vi.mocked(newQuoteRepository.updateFlight).mockResolvedValue({ id: "f1" } as never);
    await newQuoteService.updateFlight("q1", "f1", { flight_number: "X" }, AGENT);
    expect(newQuoteRepository.quoteInScopeForWrite).toHaveBeenCalledWith("q1", AGENT);
    expect(newQuoteRepository.findChildQuoteId).toHaveBeenCalledWith("flight", "f1");
    expect(newQuoteRepository.updateFlight).toHaveBeenCalledWith("f1", { flight_number: "X" });
  });

  const children: Array<[string, string, () => Promise<unknown>]> = [
    ["flight", "updateFlight", () => newQuoteService.updateFlight("qA", "c1", {}, AGENT)],
    ["flight", "removeFlight", () => newQuoteService.removeFlight("qA", "c1", AGENT)],
    ["accommodation", "updateAccommodation", () => newQuoteService.updateAccommodation("qA", "c1", {}, AGENT)],
    ["accommodation", "removeAccommodation", () => newQuoteService.removeAccommodation("qA", "c1", AGENT)],
    ["transfer", "removeTransfer", () => newQuoteService.removeTransfer("qA", "c1", AGENT)],
    ["passenger", "removePassenger", () => newQuoteService.removePassenger("qA", "c1", AGENT)],
  ];

  const nothingChanged = () => {
    expect(newQuoteRepository.updateFlight).not.toHaveBeenCalled();
    expect(newQuoteRepository.updateAccommodation).not.toHaveBeenCalled();
    expect(newQuoteRepository.removeFlight).not.toHaveBeenCalled();
    expect(newQuoteRepository.removeAccommodation).not.toHaveBeenCalled();
    expect(newQuoteRepository.removeTransfer).not.toHaveBeenCalled();
    expect(newQuoteRepository.removePassenger).not.toHaveBeenCalled();
  };

  for (const [kind, name, call] of children) {
    it(`${name} is a 404 when the ${kind} belongs to a different quote than the path's`, async () => {
      vi.mocked(newQuoteRepository.findChildQuoteId).mockResolvedValue("qB" as never);
      await expect(call()).rejects.toMatchObject({ statusCode: 404 });
      expect(newQuoteRepository.findChildQuoteId).toHaveBeenCalledWith(kind, "c1");
      nothingChanged();
    });

    it(`${name} is a 404 when the ${kind} does not exist`, async () => {
      vi.mocked(newQuoteRepository.findChildQuoteId).mockResolvedValue(null as never);
      await expect(call()).rejects.toMatchObject({ statusCode: 404 });
      nothingChanged();
    });

    it(`${name} is a 403 when the path's quote is another shop's, whoever owns the ${kind}`, async () => {
      vi.mocked(newQuoteRepository.quoteInScopeForWrite).mockResolvedValue(false as never);
      vi.mocked(newQuoteRepository.findChildQuoteId).mockResolvedValue("qA" as never);
      await expect(call()).rejects.toMatchObject({ statusCode: 403 });
      nothingChanged();
    });
  }

  it("isFreeQuoteOfChild answers for the quote that owns the child", async () => {
    vi.mocked(newQuoteRepository.findChildQuoteId).mockResolvedValue("qB" as never);
    vi.mocked(newQuoteRepository.findById).mockResolvedValue({ id: "qB", isFreeQuote: false } as never);
    expect(await newQuoteService.isFreeQuoteOfChild("flight", "f1")).toBe(false);
    vi.mocked(newQuoteRepository.findChildQuoteId).mockResolvedValue(null as never);
    expect(await newQuoteService.isFreeQuoteOfChild("flight", "f1")).toBeNull();
  });
});

describe("newQuoteService - another organisation's or unreadable quotes stay a 404", () => {
  const AGENT = { orgId: "org1", branchId: "b1", orgRole: "agent", orgRoles: ["agent"], userId: "u1", branchType: "shop", ownsHomeworkerBranch: false } as never;

  it("a write on a quote that is neither writable nor readable is a plain 404 (nothing leaks)", async () => {
    vi.mocked(newQuoteRepository.quoteInScopeForWrite).mockResolvedValue(false as never);
    vi.mocked(newQuoteRepository.quoteInScope).mockResolvedValue(false as never);
    await expect(newQuoteService.updateQuote("q1", { title: "x" } as never, AGENT)).rejects.toMatchObject({ statusCode: 404, message: "Quote not found" });
  });

  it("child ids are compared case-insensitively", async () => {
    vi.mocked(newQuoteRepository.findChildQuoteId).mockResolvedValue("ABCDEF00-0000-4000-8000-000000000001" as never);
    vi.mocked(newQuoteRepository.updateFlight).mockResolvedValue({ id: "f1" } as never);
    await expect(newQuoteService.updateFlight("abcdef00-0000-4000-8000-000000000001", "f1", {}, AGENT)).resolves.toBeDefined();
  });

  it("a child body can never set its own id or re-parent the row (id and quote_id are stripped)", async () => {
    vi.mocked(newQuoteRepository.findChildQuoteId).mockResolvedValue("q1" as never);
    vi.mocked(newQuoteRepository.updateFlight).mockResolvedValue({ id: "f1" } as never);
    vi.mocked(newQuoteRepository.updateAccommodation).mockResolvedValue({ id: "a1" } as never);
    await newQuoteService.updateFlight("q1", "f1", { flight_number: "X", quote_id: "other", id: "evil" } as never, AGENT);
    await newQuoteService.updateAccommodation("q1", "a1", { room_type: "R", quote_id: "other", id: "evil" } as never, AGENT);
    expect(newQuoteRepository.updateFlight).toHaveBeenCalledWith("f1", { flight_number: "X" });
    expect(newQuoteRepository.updateAccommodation).toHaveBeenCalledWith("a1", { room_type: "R" });
  });

  it("added children are always created under the path's quote", async () => {
    vi.mocked(newQuoteRepository.addFlight).mockResolvedValue({ id: "f1" } as never);
    await newQuoteService.addFlight("q1", { flight_number: "X", quote_id: "other", id: "evil" } as never, AGENT);
    expect(newQuoteRepository.addFlight).toHaveBeenCalledWith({ flight_number: "X", quote_id: "q1" });
  });
});

describe("newQuoteService.updateQuote — un-ticking not_for_social creates the free social copy", () => {
  // The copy is fire-and-forget from updateQuote — wait for its async chain.
  const flush = () => new Promise((r) => setTimeout(r, 10));

  const SAVED_DETAILS = {
    id: "q1", transaction_id: "t1", isFreeQuote: false, not_for_social: false, quote_status: "in_play",
    holiday_type_id: "ht1", travel_date: "2027-05-01", quote_type: "package", title: "Saved title",
    sales_price: "600", adult: 2, child: 1, discounts: "100", service_charge: "50", price_per_person: "166.67",
    quote_token: "tok", quote_sent_at: new Date(), accepted_at: new Date(), parent_quote_id: "p0",
    tags: ["beach"],
    flights: [
      { id: "f1", quote_id: "q1", flight_type: "outbound", leg_order: 0, flight_number: "BA1", departing_airport_name: "x" },
      { id: "f2", quote_id: "q1", flight_type: "outbound", leg_order: 1, flight_number: "BA2" },
      { id: "f3", quote_id: "q1", flight_type: "inbound", leg_order: 0, flight_number: "BA3" },
    ],
    accommodations: [
      { id: "a1", quote_id: "q1", is_primary: true, accomodation_id: "acc1", accomodation_name: "Hotel" },
      { id: "a2", quote_id: "q1", is_primary: false, accomodation_id: "acc2", no_of_nights: 2 },
    ],
    transfers: [{ id: "tr1", pick_up_location: "A" }],
    carHires: [{ id: "c1", pick_up_location: "B" }],
    attractionTickets: [{ id: "at1", ticket_type: "zoo" }],
    loungePasses: [{ id: "l1", terminal: "T2" }],
    airportParkings: [{ id: "p1", parking_type: "long" }],
    cruises: [{ cruise_name: "Fjords", cruise_line: "Line", ship: "Ship", extras: [{ name: "Wifi" }], itinerary: [{ day_number: 1, description: "Day one", sub_description: "sub" }], pre_cruise_stay: 1, post_cruise_stay: 2, tour_operator_id: "op1" }],
    passengers: [{ type: "child", age: 7 }, { type: "adult", age: 40 }],
  };

  function arrange(opts: { before: Record<string, unknown>; isTest?: boolean; details?: Record<string, unknown> }) {
    vi.mocked(newQuoteRepository.findById).mockResolvedValue({ id: "q1", transaction_id: "t1", isFreeQuote: false, not_for_social: true, ...opts.before } as never);
    vi.mocked(newQuoteRepository.update).mockResolvedValue({ id: "q1", transaction_id: "t1", isFreeQuote: false } as never);
    vi.mocked(newQuoteRepository.findWithDetails).mockResolvedValue((opts.details ?? SAVED_DETAILS) as never);
    vi.mocked(transactionRepository.findById).mockResolvedValue({ id: "t1", org_id: "org1", user_id: "u1", is_test: opts.isTest ?? false } as never);
    vi.mocked(transactionRepository.create).mockResolvedValue({ id: "freeTxn" } as never);
    vi.mocked(newQuoteRepository.create).mockResolvedValue({ id: "freeQ" } as never);
    vi.mocked(quoteImageRepository.getByQuoteId).mockResolvedValue([{ url: "https://cdn.example.com/a.jpg" }] as never);
  }

  it("true -> false creates a free copy from the post-update quote", async () => {
    arrange({ before: {} });
    vi.mocked(newQuoteRepository.upsertCruise).mockResolvedValue(["extra-new"]);

    await newQuoteService.updateQuote("q1", { not_for_social: false, title: "Saved title" } as never, TRUSTED);
    await flush();

    // Copy is read AFTER the update wrote.
    expect(vi.mocked(newQuoteRepository.update).mock.invocationCallOrder[0])
      .toBeLessThan(vi.mocked(newQuoteRepository.findWithDetails).mock.invocationCallOrder[0]);
    expect(transactionRepository.create).toHaveBeenCalledWith(expect.objectContaining({ status: "on_quote", user_id: "u1", is_test: false }));

    const created = vi.mocked(newQuoteRepository.create).mock.calls[0][0] as Record<string, unknown>;
    expect(created).toMatchObject({
      transaction_id: "freeTxn", isFreeQuote: true, isQuoteCopy: false, not_for_social: false,
      title: "Saved title", sales_price: "600", discounts: null, service_charge: null,
      price_per_person: "200.00", // 600 / (2 adults + 1 child), discount + service charge cleared
    });
    for (const key of ["id", "quote_token", "quote_sent_at", "accepted_at", "parent_quote_id"]) {
      expect(created).not.toHaveProperty(key);
    }

    const copyId = "freeQ";
    expect(newQuoteRepository.upsertFlightByType).toHaveBeenCalledWith(copyId, "outbound", expect.objectContaining({ flight_number: "BA1" }), 0);
    expect(newQuoteRepository.upsertFlightByType).toHaveBeenCalledWith(copyId, "inbound", expect.objectContaining({ flight_number: "BA3" }), 0);
    expect(newQuoteRepository.replaceConnectingLegs).toHaveBeenCalledWith(copyId, "outbound", [expect.objectContaining({ flight_number: "BA2" })]);
    expect(newQuoteRepository.upsertPrimaryAccommodation).toHaveBeenCalledWith(copyId, expect.objectContaining({ accomodation_id: "acc1" }));
    expect(newQuoteRepository.replaceExtraAccommodations).toHaveBeenCalledWith(copyId, [expect.objectContaining({ accomodation_id: "acc2" })]);
    expect(newQuoteRepository.replaceTransfers).toHaveBeenCalledWith(copyId, [expect.objectContaining({ pick_up_location: "A" })]);
    expect(newQuoteRepository.replaceCarHires).toHaveBeenCalledWith(copyId, [expect.objectContaining({ pick_up_location: "B" })]);
    expect(newQuoteRepository.replaceAttractionTickets).toHaveBeenCalledWith(copyId, [expect.objectContaining({ ticket_type: "zoo" })]);
    expect(newQuoteRepository.replaceLoungePasses).toHaveBeenCalledWith(copyId, [expect.objectContaining({ terminal: "T2" })]);
    expect(newQuoteRepository.replaceAirportParkings).toHaveBeenCalledWith(copyId, [expect.objectContaining({ parking_type: "long" })]);
    expect(newQuoteRepository.upsertCruise).toHaveBeenCalledWith(copyId, expect.objectContaining({ cruiseTitle: "Fjords", cruiseExtras: "Wifi", tourOperatorId: "op1" }));
    expect(newQuoteRepository.replaceChildPassengers).toHaveBeenCalledWith(copyId, "quote", [7]);
    expect(quoteImageRepository.addImages).toHaveBeenCalledWith(copyId, ["https://cdn.example.com/a.jpg"]);
    // images are not pushed back into the accommodation/lodge libraries for the copy
    expect(newQuoteRepository.saveImagesToAccommodation).not.toHaveBeenCalled();
    expect(tagService.addQuoteTags).toHaveBeenCalledWith(copyId, ["beach"]);
    // a cruise extra the save created is recorded in the catalogue history
    expect(recordCatalogueCreates).toHaveBeenCalledWith("cruise-extras", ["extra-new"]);
  });

  it("syncs the copy's embedding with the ORIGINAL transaction's org", async () => {
    arrange({ before: {} });
    vi.mocked(newQuoteRepository.isEmbeddableFreeQuote).mockResolvedValue(true as never);

    await newQuoteService.updateQuote("q1", { not_for_social: false } as never, TRUSTED);
    await flush();

    expect(aiEmbeddingsService.syncSource).toHaveBeenCalledWith(expect.objectContaining({ orgId: "org1", sourceId: "freeQ" }));
  });

  it("does not create a copy when it was already false (false -> false)", async () => {
    arrange({ before: { not_for_social: false } });
    await newQuoteService.updateQuote("q1", { not_for_social: false } as never, TRUSTED);
    await flush();
    expect(newQuoteRepository.create).not.toHaveBeenCalled();
    expect(transactionRepository.create).not.toHaveBeenCalled();
  });

  it("does not create a copy when set to true (false -> true and true -> true)", async () => {
    arrange({ before: { not_for_social: false } });
    await newQuoteService.updateQuote("q1", { not_for_social: true } as never, TRUSTED);
    arrange({ before: { not_for_social: true } });
    await newQuoteService.updateQuote("q1", { not_for_social: true } as never, TRUSTED);
    await flush();
    expect(newQuoteRepository.create).not.toHaveBeenCalled();
  });

  it("does not create a copy when not_for_social is absent from the payload", async () => {
    arrange({ before: {} });
    await newQuoteService.updateQuote("q1", { title: "Renamed" } as never, TRUSTED);
    await flush();
    expect(newQuoteRepository.create).not.toHaveBeenCalled();
  });

  it("does not create a copy for a free quote", async () => {
    arrange({ before: { isFreeQuote: true } });
    await newQuoteService.updateQuote("q1", { not_for_social: false } as never, TRUSTED);
    await flush();
    expect(newQuoteRepository.create).not.toHaveBeenCalled();
  });

  it("does not create a copy for a test transaction", async () => {
    arrange({ before: {}, isTest: true });
    await newQuoteService.updateQuote("q1", { not_for_social: false } as never, TRUSTED);
    await flush();
    expect(transactionRepository.create).not.toHaveBeenCalled();
    expect(newQuoteRepository.create).not.toHaveBeenCalled();
  });

  it("a failure creating the copy does not fail the update", async () => {
    arrange({ before: {} });
    vi.mocked(newQuoteRepository.create).mockRejectedValue(new Error("boom"));
    const errSpy = vi.spyOn(console, "error").mockImplementation(() => undefined);

    await expect(newQuoteService.updateQuote("q1", { not_for_social: false } as never, TRUSTED)).resolves.toBeDefined();
    await flush();

    expect(errSpy).toHaveBeenCalled();
    errSpy.mockRestore();
  });
});

describe("newQuoteService.getPortalPushMessage: headed with the deal's own agency", () => {
  it("names the agency, and the deal title is the body", async () => {
    vi.mocked(newQuoteRepository.findTitleAndPortalVisibilityById).mockResolvedValue({ title: "Cyprus Beach Deal", show_on_portal: true, agencyName: "Sunny Holidays" } as never);
    expect(await newQuoteService.getPortalPushMessage("q1", TRUSTED)).toEqual({ title: "Latest Holiday Deals from Sunny Holidays", body: "Cyprus Beach Deal", orgId: null });
  });
  it("with no agency name it is a neutral heading, never a fixed brand", async () => {
    vi.mocked(newQuoteRepository.findTitleAndPortalVisibilityById).mockResolvedValue({ title: null, show_on_portal: true, agencyName: null } as never);
    expect(await newQuoteService.getPortalPushMessage("q1", TRUSTED)).toEqual({ title: "Latest holiday deals", body: "Check out our latest travel deal!", orgId: null });
  });
  it("refuses a deal outside the caller's scope, and an unknown one", async () => {
    vi.mocked(newQuoteRepository.quoteInScope).mockResolvedValue(false as never);
    await expect(newQuoteService.getPortalPushMessage("q1", TRUSTED)).rejects.toMatchObject({ statusCode: 404 });
    vi.mocked(newQuoteRepository.quoteInScope).mockResolvedValue(true as never);
    vi.mocked(newQuoteRepository.findTitleAndPortalVisibilityById).mockResolvedValue(undefined as never);
    await expect(newQuoteService.getPortalPushMessage("q1", TRUSTED)).rejects.toMatchObject({ statusCode: 404 });
  });
});

describe("newQuoteService.sendPortalPush: only the deal's own agency is notified", () => {
  beforeEach(() => {
    portalPushCooldown.reset();
    vi.mocked(pushNotificationService.sendToOrg).mockReset();
    vi.mocked(newQuoteRepository.isLivePortalDeal).mockResolvedValue(true as never);
  });
  it("sends to that agency's org id and nowhere else", async () => {
    vi.mocked(pushNotificationService.sendToOrg).mockResolvedValue(3);
    vi.mocked(newQuoteRepository.findTitleAndPortalVisibilityById).mockResolvedValue({ title: "Deal A", show_on_portal: true, agencyName: "Agency A", orgId: "org-a" } as never);
    expect(await newQuoteService.sendPortalPush("q1", TRUSTED)).toBe(3);
    expect(pushNotificationService.sendToOrg).toHaveBeenCalledTimes(1);
    expect(pushNotificationService.sendToOrg).toHaveBeenCalledWith("org-a", { title: "Latest Holiday Deals from Agency A", body: "Deal A", url: "/portal" });
    expect(newQuoteRepository.isLivePortalDeal).toHaveBeenCalledWith("q1", "org-a");
  });
  it("a deal with no resolvable agency sends nothing and is a plain 400", async () => {
    vi.mocked(newQuoteRepository.findTitleAndPortalVisibilityById).mockResolvedValue({ title: "Deal", show_on_portal: true, agencyName: null, orgId: null } as never);
    await expect(newQuoteService.sendPortalPush("q1", TRUSTED)).rejects.toMatchObject({ statusCode: 400 });
    expect(pushNotificationService.sendToOrg).not.toHaveBeenCalled();
  });
  it("a deal the caller cannot act on sends nothing", async () => {
    vi.mocked(newQuoteRepository.quoteInScope).mockResolvedValue(false as never);
    await expect(newQuoteService.sendPortalPush("q1", TRUSTED)).rejects.toMatchObject({ statusCode: 404 });
    expect(pushNotificationService.sendToOrg).not.toHaveBeenCalled();
    vi.mocked(newQuoteRepository.quoteInScope).mockResolvedValue(true as never);
  });
  it("a quote that is not a live published deal (a customer's private quote) is a plain 400 and nothing is sent", async () => {
    vi.mocked(newQuoteRepository.findTitleAndPortalVisibilityById).mockResolvedValue({ title: "Mrs Jones - Maldives", show_on_portal: false, agencyName: "Agency A", orgId: "org-a" } as never);
    vi.mocked(newQuoteRepository.isLivePortalDeal).mockResolvedValue(false as never);
    await expect(newQuoteService.sendPortalPush("q1", TRUSTED)).rejects.toMatchObject({ statusCode: 400 });
    expect(pushNotificationService.sendToOrg).not.toHaveBeenCalled();
    expect(portalPushCooldown.remainingMs("q1")).toBe(0);
  });
  it("the same deal cannot be pushed again for 6 hours: a plain 429 says when it can go again", async () => {
    vi.mocked(pushNotificationService.sendToOrg).mockResolvedValue(2);
    vi.mocked(newQuoteRepository.findTitleAndPortalVisibilityById).mockResolvedValue({ title: "Deal A", show_on_portal: true, agencyName: "Agency A", orgId: "org-a" } as never);
    await newQuoteService.sendPortalPush("q1", TRUSTED);
    const refused = newQuoteService.sendPortalPush("q1", TRUSTED);
    await expect(refused).rejects.toMatchObject({ statusCode: 429 });
    await expect(refused).rejects.toThrow(/can be sent again in (5 hours 59 minutes|6 hours)./);
    expect(pushNotificationService.sendToOrg).toHaveBeenCalledTimes(1);
    // Another deal is unaffected.
    await newQuoteService.sendPortalPush("q2", TRUSTED);
    expect(pushNotificationService.sendToOrg).toHaveBeenCalledTimes(2);
  });
  it("a push that fails does not start the cooldown", async () => {
    vi.mocked(pushNotificationService.sendToOrg).mockRejectedValueOnce(new Error("push service down")).mockResolvedValue(1);
    vi.mocked(newQuoteRepository.findTitleAndPortalVisibilityById).mockResolvedValue({ title: "Deal A", show_on_portal: true, agencyName: "Agency A", orgId: "org-a" } as never);
    await expect(newQuoteService.sendPortalPush("q1", TRUSTED)).rejects.toThrow("push service down");
    await expect(newQuoteService.sendPortalPush("q1", TRUSTED)).resolves.toBe(1);
  });
});

describe("newQuoteService.updateQuote - hidden sections (null = delete, absent = untouched)", () => {
  beforeEach(() => {
    vi.mocked(newQuoteRepository.findById).mockResolvedValue({ id: "q1", transaction_id: "t1", quote_status: "quoted", isFreeQuote: false } as never);
    vi.mocked(newQuoteRepository.findWithDetails).mockResolvedValue({ id: "q1" } as never);
  });

  it("explicit null outboundFlight and inboundFlight delete every flight row of that direction", async () => {
    await newQuoteService.updateQuote("q1", { outboundFlight: null, inboundFlight: null } as never, TRUSTED);
    expect(newQuoteRepository.deleteFlightsByType).toHaveBeenCalledWith("q1", "outbound");
    expect(newQuoteRepository.deleteFlightsByType).toHaveBeenCalledWith("q1", "inbound");
    expect(newQuoteRepository.upsertFlightByType).not.toHaveBeenCalled();
    expect(newQuoteRepository.replaceConnectingLegs).not.toHaveBeenCalled();
  });

  it("empty connecting-leg arrays (and null) delete the connecting legs", async () => {
    await newQuoteService.updateQuote("q1", { outboundConnectingLegs: [], inboundConnectingLegs: null } as never, TRUSTED);
    expect(newQuoteRepository.replaceConnectingLegs).toHaveBeenCalledWith("q1", "outbound", []);
    expect(newQuoteRepository.replaceConnectingLegs).toHaveBeenCalledWith("q1", "inbound", []);
  });

  it("explicit null primaryAccommodation deletes the primary accommodation only", async () => {
    await newQuoteService.updateQuote("q1", { primaryAccommodation: null } as never, TRUSTED);
    expect(newQuoteRepository.deletePrimaryAccommodation).toHaveBeenCalledWith("q1");
    expect(newQuoteRepository.upsertPrimaryAccommodation).not.toHaveBeenCalled();
    expect(newQuoteRepository.replaceExtraAccommodations).not.toHaveBeenCalled();
  });

  it("absent keys leave flights, legs and accommodation untouched", async () => {
    await newQuoteService.updateQuote("q1", { title: "x" } as never, TRUSTED);
    expect(newQuoteRepository.deleteFlightsByType).not.toHaveBeenCalled();
    expect(newQuoteRepository.deletePrimaryAccommodation).not.toHaveBeenCalled();
    expect(newQuoteRepository.upsertFlightByType).not.toHaveBeenCalled();
    expect(newQuoteRepository.replaceConnectingLegs).not.toHaveBeenCalled();
    expect(newQuoteRepository.upsertPrimaryAccommodation).not.toHaveBeenCalled();
  });

  it("one-way: an outbound flight with no inbound key saves only the outbound row", async () => {
    await newQuoteService.updateQuote("q1", { outboundFlight: { flight_number: "BA1" } } as never, TRUSTED);
    expect(newQuoteRepository.upsertFlightByType).toHaveBeenCalledTimes(1);
    expect(newQuoteRepository.upsertFlightByType).toHaveBeenCalledWith("q1", "outbound", { flight_number: "BA1" }, 0);
    expect(newQuoteRepository.deleteFlightsByType).not.toHaveBeenCalled();
  });

  it("persists star_rating on the primary accommodation", async () => {
    await newQuoteService.updateQuote("q1", { primaryAccommodation: { accomodation_id: "a1", star_rating: 4 } } as never, TRUSTED);
    expect(newQuoteRepository.upsertPrimaryAccommodation).toHaveBeenCalledWith("q1", { accomodation_id: "a1", star_rating: 4 });
  });

  it("rejects an out-of-range star_rating (400) before any write", async () => {
    await expect(newQuoteService.updateQuote("q1", { primaryAccommodation: { star_rating: 6 } } as never, TRUSTED)).rejects.toMatchObject({ statusCode: 400 });
    expect(newQuoteRepository.upsertPrimaryAccommodation).not.toHaveBeenCalled();
  });

  it("accepts num_of_nights 0 (Flight Only)", async () => {
    vi.mocked(newQuoteRepository.update).mockResolvedValue({ id: "q1", transaction_id: "t1" } as never);
    await newQuoteService.updateQuote("q1", { num_of_nights: 0 } as never, TRUSTED);
    expect(vi.mocked(newQuoteRepository.update).mock.calls[0][1]).toMatchObject({ num_of_nights: 0 });
  });
});

describe("newQuoteService.updateQuote - extra accommodation star_rating", () => {
  it("rejects an out-of-range star_rating on an extra accommodation (400) before any write", async () => {
    await expect(newQuoteService.updateQuote("q1", { extraAccommodations: [{ star_rating: 9 }] } as never, TRUSTED)).rejects.toMatchObject({ statusCode: 400 });
    expect(newQuoteRepository.replaceExtraAccommodations).not.toHaveBeenCalled();
  });
});

describe("newQuoteService.updateQuote — deal.lost log", () => {
  async function markLost(row: Record<string, unknown>) {
    const record = vi.spyOn(activityLogService, "recordEntity").mockImplementation(() => undefined);
    vi.mocked(newQuoteRepository.findById).mockResolvedValue({ id: "q1", transaction_id: "t1", quote_status: "quoted", isQuoteCopy: false, isFreeQuote: false, ...row } as never);
    vi.mocked(newQuoteRepository.update).mockResolvedValue({ id: "q1", transaction_id: "t1", isQuoteCopy: false, isFreeQuote: false, ...row } as never);
    vi.mocked(newQuoteRepository.findWithDetails).mockResolvedValue({ id: "q1" } as never);
    vi.mocked(transactionRepository.findById).mockResolvedValue({ id: "t1", status: "on_quote" } as never);
    await newQuoteService.updateQuote("q1", { quote_status: "lost" } as never, TRUSTED);
    const logged = record.mock.calls.some((c) => c[1] === "deal.lost");
    record.mockRestore();
    return logged;
  }

  it("logs deal.lost when a main quote moves into lost", async () => {
    expect(await markLost({})).toBe(true);
  });

  it("does not log it again for a quote that was already lost", async () => {
    expect(await markLost({ quote_status: "lost" })).toBe(false);
  });

  it("does not log it for a quote copy or a free quote, which the Daily Brief does not count as a lost deal", async () => {
    expect(await markLost({ isQuoteCopy: true })).toBe(false);
    expect(await markLost({ isFreeQuote: true })).toBe(false);
  });
});

describe("newQuoteService.createSocialQuote — linkImagesToInventory", () => {
  const payload = { holiday_type_id: "h1", travel_date: "2027-06-01", quote_type: "manual", images: ["https://cdn.test/a.jpg"], primaryAccommodation: { accomodation_id: "acc1" }, lodge_id: "lodge1", is_active: false };
  beforeEach(() => {
    vi.mocked(transactionRepository.create).mockResolvedValue({ id: "t1" } as never);
    vi.mocked(transactionRepository.findById).mockResolvedValue({ id: "t1", org_id: null, status: "on_quote", is_test: true } as never);
    vi.mocked(newQuoteRepository.create).mockResolvedValue({ id: "q1" } as never);
  });

  it("keeps the photos out of the shared accommodation and lodge libraries when asked", async () => {
    await newQuoteService.createSocialQuote("u1", payload as never, TRUSTED, { linkImagesToInventory: false });
    expect(quoteImageRepository.addImages).toHaveBeenCalledWith("q1", ["https://cdn.test/a.jpg"]);
    expect(newQuoteRepository.saveImagesToAccommodation).not.toHaveBeenCalled();
    expect(newQuoteRepository.saveImagesToLodge).not.toHaveBeenCalled();
  });

  it("still links them by default (a normal social quote is unchanged)", async () => {
    await newQuoteService.createSocialQuote("u1", payload as never, TRUSTED);
    expect(newQuoteRepository.saveImagesToAccommodation).toHaveBeenCalledWith("acc1", ["https://cdn.test/a.jpg"]);
    expect(newQuoteRepository.saveImagesToLodge).toHaveBeenCalledWith("lodge1", ["https://cdn.test/a.jpg"]);
  });

  it("creates the quote as given: free, and inactive when the caller says so", async () => {
    await newQuoteService.createSocialQuote("u1", payload as never, TRUSTED, { linkImagesToInventory: false });
    expect(vi.mocked(newQuoteRepository.create).mock.calls[0][0]).toMatchObject({ isFreeQuote: true, is_active: false, transaction_id: "t1" });
  });
});

describe("newQuoteService.activateFreeQuote", () => {
  it("makes the quote active (write scope checked) and syncs its embedding", async () => {
    vi.mocked(newQuoteRepository.update).mockResolvedValue({ id: "q1", transaction_id: "t1" } as never);
    vi.mocked(transactionRepository.findById).mockResolvedValue({ id: "t1", org_id: "o1" } as never);
    vi.mocked(newQuoteRepository.isEmbeddableFreeQuote).mockResolvedValue(false as never);
    await newQuoteService.activateFreeQuote("q1", TRUSTED);
    expect(newQuoteRepository.update).toHaveBeenCalledWith("q1", { is_active: true });
  });

  it("is a 404 when the quote is gone, and writes nothing when the write scope refuses", async () => {
    vi.mocked(newQuoteRepository.update).mockResolvedValue(undefined as never);
    await expect(newQuoteService.activateFreeQuote("q1", TRUSTED)).rejects.toMatchObject({ statusCode: 404 });
    vi.mocked(newQuoteRepository.update).mockClear();
    vi.mocked(newQuoteRepository.quoteInScopeForWrite).mockResolvedValue(false as never);
    vi.mocked(newQuoteRepository.quoteInScope).mockResolvedValue(false as never);
    await expect(newQuoteService.activateFreeQuote("q1", { orgId: "o1" } as never)).rejects.toBeDefined();
    expect(newQuoteRepository.update).not.toHaveBeenCalled();
  });
});

describe("newQuoteService.getFreeQuoteCard", () => {
  it("passes includeInactive through for a copy that is not live yet", async () => {
    vi.mocked(newQuoteRepository.findFreeQuoteCardById).mockResolvedValue({ id: "q1" } as never);
    await newQuoteService.getFreeQuoteCard("q1", TRUSTED, { includeInactive: true });
    expect(newQuoteRepository.findFreeQuoteCardById).toHaveBeenCalledWith("q1", TRUSTED, { includeInactive: true });
  });

  it("returns the board's card row for the caller's scope", async () => {
    const row = { id: "q1", community_post_id: "cp1", communitySourceWarning: "changed" };
    vi.mocked(newQuoteRepository.findFreeQuoteCardById).mockResolvedValue(row as never);
    const scope = { orgId: "o1" } as never;
    expect(await newQuoteService.getFreeQuoteCard("q1", scope)).toBe(row);
    expect(newQuoteRepository.findFreeQuoteCardById).toHaveBeenCalledWith("q1", scope, {});
  });

  it("is a 404 when the quote is out of scope, deleted or not a live free quote", async () => {
    vi.mocked(newQuoteRepository.findFreeQuoteCardById).mockResolvedValue(null);
    await expect(newQuoteService.getFreeQuoteCard("q1", { orgId: "o1" } as never)).rejects.toMatchObject({ statusCode: 404 });
  });
});

describe("newQuoteService.getFreeQuoteBoardFacets", () => {
  const zero = { med: 0, car: 0, usa: 0, uae: 0, uk: 0, lodge: 0, cruise: 0, other: 0 };
  const statuses = { all: 0, not_generated: 0, draft: 0, scheduled: 0, posted: 0 };
  const run = async (counts: { types?: Partial<typeof zero>; dests?: { value: string; count: number }[] }, board: { types?: string[]; dests?: string[] } = {}) => {
    vi.mocked(newQuoteRepository.countFreeQuoteBoardFacets).mockResolvedValue({ total: 3, statuses, types: { ...zero, ...counts.types }, dests: counts.dests ?? [] });
    return newQuoteService.getFreeQuoteBoardFacets({ board: { types: [], dests: [], featured: false, ...board } } as never, TRUSTED);
  };

  it("lists every type in tile order with zeros, and other only with posts or when picked", async () => {
    const plain = await run({ types: { med: 2 } });
    expect(plain.types.map((t) => t.key)).toEqual(["med", "car", "usa", "uae", "uk", "lodge", "cruise"]);
    expect(plain.types[0]).toEqual({ key: "med", label: "Mediterranean", count: 2 });
    expect((await run({ types: { other: 1 } })).types.at(-1)).toEqual({ key: "other", label: "Other", count: 1 });
    expect((await run({}, { types: ["other"] })).types.at(-1)).toEqual({ key: "other", label: "Other", count: 0 });
  });

  it("sorts destinations busiest first then by name, keeping picked ones at 0", async () => {
    const facets = await run({ dests: [{ value: "Rome", count: 1 }, { value: "Majorca", count: 4 }, { value: "Athens", count: 1 }] }, { dests: ["majorca", "Nowhere"] });
    expect(facets.dests).toEqual([
      { value: "Majorca", count: 4 },
      { value: "Athens", count: 1 },
      { value: "Rome", count: 1 },
      { value: "Nowhere", count: 0 },
    ]);
  });

  it("limits the list to 200 but keeps a picked place beyond it with its real count", async () => {
    const dests = Array.from({ length: 205 }, (_, i) => ({ value: `Place ${String(i).padStart(3, "0")}`, count: 1 }));
    const facets = await run({ dests }, { dests: ["place 204"] });
    expect(facets.dests).toHaveLength(201);
    expect(facets.dests.at(-1)).toEqual({ value: "Place 204", count: 1 });
  });
});
