import { describe, it, expect, vi, beforeEach } from "vitest";

const mocks = vi.hoisted(() => ({
  repo: { findVisiblePaginated: vi.fn(), findVisibleRowById: vi.fn(), findVisibleById: vi.fn(), findById: vi.fn(), findAllPaginated: vi.fn(), updateStatus: vi.fn() },
  social: { findCommunityCopy: vi.fn(), findStaleCommunityCopyQuoteIds: vi.fn(), releaseDeletedCommunityCopies: vi.fn(), generateCommunityQuotePost: vi.fn() },
  quote: { createSocialQuote: vi.fn(), getFreeQuoteCard: vi.fn(), deleteQuote: vi.fn(), activateFreeQuote: vi.fn() },
  operators: { listActiveCatalogue: vi.fn() },
  mapper: { mapJsonToIds: vi.fn() },
  packageType: { findByName: vi.fn(), findById: vi.fn() },
  link: { isOperatorLinked: vi.fn(), ensureLinkForOrg: vi.fn(), getOperatorCommission: vi.fn() },
  images: { copyCommunityImagesToQuote: vi.fn(), removeCopiedQuoteImages: vi.fn() },
  record: vi.fn(),
}));
vi.mock("./community-post.repository", () => ({ communityPostRepository: mocks.repo }));
vi.mock("../social-post/social-post.service", () => ({ socialPostService: mocks.social }));
vi.mock("../quote/quote.service", () => ({ newQuoteService: mocks.quote }));
vi.mock("../json-mapper/json-mapper.service", () => ({ jsonMapperService: mocks.mapper }));
vi.mock("../../settings/package-type/package-type.service", () => ({ packageTypeSettingsService: mocks.packageType }));
vi.mock("../tour-operator/tour-operator-link.service", () => ({ tourOperatorLinkService: mocks.link }));
vi.mock("../tour-operator/tour-operator.service", () => ({ tourOperatorService: mocks.operators }));
vi.mock("./community-post.images", () => mocks.images);
vi.mock("../activity-log/activity-log.service", () => ({ activityLogService: { recordEntity: mocks.record } }));

import { communityPostService } from "./community-post.service";
import type { Scope } from "../../utils/scope";

const scope = (over: Partial<Scope> = {}): Scope => ({ orgId: "o1", branchId: "b1", orgRole: "agent", orgRoles: ["agent"], userId: "u1", branchType: "shop", ownsHomeworkerBranch: false, ...over });
const row = (over: Record<string, unknown> = {}) => ({
  id: "c1", title: "T", subtitle: null, destination: "Spain", country: null, hotel_name: "H", tour_operator: null, departure_airport: null, board_basis: null,
  nights: 7, travel_date: "2027-06-01", price: "499.00", price_basis: "pp", currency: "GBP", deal_url: null,
  images: [{ url: "/u", sourceUrl: "https://x/a.jpg" }], created_at: new Date("2026-12-01T10:00:00Z"), added_post_id: null, added_quote_id: null,
  region: "med", hook: null, caption: null, who_for: null, poster_name: null, price_per_person: "499.00", is_new: false, ...over,
});
const FACETS = {
  when: { today: 0, yesterday: 0, week: 0, all: 1 }, regions: [], dests: [], price: [], board: [], who: [], from: [],
};
const FILTERS = { page: 1, pageSize: 24, when: "all" as const, sort: "new" as const, regions: [], dests: [], price: [], board: [], who: [], from: [], added: "all" as const };
const post = (over: Record<string, unknown> = {}) => ({
  id: "c1", title: "Costa Escape", subtitle: null, destination: "Majorca", country: "Spain", hotel_name: "Hotel Sol", tour_operator: "Jet2 Holidays",
  departure_airport: "Manchester", board_basis: "All Inclusive", nights: 7, travel_date: "2027-06-01", price: "499.00", price_basis: "pp", currency: "GBP",
  deal_url: "https://deal", images: [{ url: "/api/v2/files/img?key=community-posts%2Fc1%2Fa.jpg", sourceUrl: "https://x/a.jpg" }],
  content_updated_at: new Date("2026-12-01T10:00:00Z"), form_values: null, ...over,
});
const ids = (over: Record<string, unknown> = {}) => ({
  countryId: "co1", destinationId: "de1", resortId: "re1", accommodationId: "ac1", boardBasisId: "bb1", tourOperatorId: "to1",
  outboundDepartAirportId: "ap1", warnings: [], ...over,
});

beforeEach(() => {
  vi.resetAllMocks();
  mocks.social.findCommunityCopy.mockResolvedValue(null);
  mocks.social.releaseDeletedCommunityCopies.mockResolvedValue(undefined);
  mocks.social.findStaleCommunityCopyQuoteIds.mockResolvedValue([]);
  mocks.packageType.findByName.mockResolvedValue({ id: "pt1", name: "Package Holiday" });
  mocks.mapper.mapJsonToIds.mockResolvedValue(ids());
  mocks.images.copyCommunityImagesToQuote.mockResolvedValue({ urls: ["/api/v2/files/img?key=quote-images%2Fn.jpg"], skipped: 0 });
  mocks.images.removeCopiedQuoteImages.mockResolvedValue(undefined);
  mocks.quote.createSocialQuote.mockResolvedValue({ id: "q1" });
  mocks.quote.getFreeQuoteCard.mockResolvedValue({ id: "q1", num_of_nights: 7, travel_date: "2027-06-01" });
  mocks.quote.deleteQuote.mockResolvedValue(undefined);
  mocks.quote.activateFreeQuote.mockResolvedValue(undefined);
  mocks.link.getOperatorCommission.mockResolvedValue({ name: "Jet2 Holidays", percentage: 10 });
  mocks.operators.listActiveCatalogue.mockResolvedValue([{ id: "to9", name: "Jet2 Holidays", code: null, logo_url: null }]);
  mocks.social.generateCommunityQuotePost.mockResolvedValue({ deal: { id: "d1", quote_id: "q1" }, lostRace: false, generationFailed: false });
});

describe("list and get", () => {
  it("maps rows to the staff item shape (no sourceUrl, ISO createdAt) and passes the scope", async () => {
    mocks.repo.findVisiblePaginated.mockResolvedValue({ rows: [row({ added_post_id: "g1" })], total: 1, facets: FACETS, summary: { all: 1, newToday: 0 } });
    const s = scope();
    const page = await communityPostService.list(FILTERS, s);
    expect(mocks.repo.findVisiblePaginated).toHaveBeenCalledWith(FILTERS, s);
    expect(page).toEqual({
      total: 1, page: 1, pageSize: 24, facets: FACETS, summary: { all: 1, newToday: 0 },
      items: [{
        id: "c1", title: "T", subtitle: null, destination: "Spain", country: null, hotelName: "H", tourOperator: null, departureAirport: null, boardBasis: null,
        nights: 7, travelDate: "2027-06-01", price: "499.00", priceBasis: "pp", currency: "GBP", dealUrl: null, images: [{ url: "/u" }],
        createdAt: "2026-12-01T10:00:00.000Z", region: "med", regionLabel: "Mediterranean", hook: null, caption: null, whoFor: null, posterName: null,
        pricePerPerson: "499.00", isNew: false, addedPostId: "g1", addedQuoteId: null,
      }],
    });
  });
  it("shows a stored tile, hook, caption, audience, poster and the derived figures; a row with no tile reads as Other", async () => {
    mocks.repo.findVisiblePaginated.mockResolvedValue({
      rows: [
        row({ region: "car", hook: "Price drop", caption: "Lovely", who_for: "Families", poster_name: "Dana Finder", price_per_person: "250.00", is_new: true, price: "500.00", price_basis: "total" }),
        row({ id: "c2", region: null }),
      ],
      total: 2, facets: FACETS, summary: { all: 2, newToday: 1 },
    });
    const { items } = await communityPostService.list(FILTERS, scope());
    expect(items[0]).toMatchObject({ region: "car", regionLabel: "Caribbean", hook: "Price drop", caption: "Lovely", whoFor: "Families", posterName: "Dana Finder", pricePerPerson: "250.00", isNew: true, priceBasis: "total" });
    expect(items[1]).toMatchObject({ region: "other", regionLabel: "Other" });
  });
  it("404s a post that is hidden, withdrawn, past or unknown", async () => {
    mocks.repo.findVisibleRowById.mockResolvedValue(null);
    await expect(communityPostService.getById("c1", scope())).rejects.toMatchObject({ statusCode: 404 });
  });
});

describe("addToSocial", () => {
  it("applies the role/agency/shop rules through the social post service (403s surface as they are) and creates nothing", async () => {
    mocks.repo.findVisibleById.mockResolvedValue(post());
    const refused = Object.assign(new Error("You do not have permission to create general posts"), { statusCode: 403 });
    mocks.social.findCommunityCopy.mockRejectedValue(refused);
    const s = scope({ orgRole: "homeworker", orgRoles: ["homeworker"] });
    await expect(communityPostService.addToSocial("c1", s)).rejects.toBe(refused);
    expect(mocks.social.findCommunityCopy).toHaveBeenCalledWith("c1", s);
    expect(mocks.quote.createSocialQuote).not.toHaveBeenCalled();
    expect(mocks.record).not.toHaveBeenCalled();
  });
  it("404s a hidden or past post", async () => {
    mocks.repo.findVisibleById.mockResolvedValue(null);
    await expect(communityPostService.addToSocial("c1", scope())).rejects.toMatchObject({ statusCode: 404 });
    expect(mocks.social.findCommunityCopy).not.toHaveBeenCalled();
  });
  it("is a 422 for a deal with no travel date, and for a non-GBP price, before anything is copied or created", async () => {
    mocks.repo.findVisibleById.mockResolvedValue(post({ travel_date: null }));
    await expect(communityPostService.addToSocial("c1", scope())).rejects.toMatchObject({ statusCode: 422 });
    mocks.repo.findVisibleById.mockResolvedValue(post({ currency: "EUR" }));
    await expect(communityPostService.addToSocial("c1", scope())).rejects.toMatchObject({ statusCode: 422 });
    expect(mocks.images.copyCommunityImagesToQuote).not.toHaveBeenCalled();
    expect(mocks.quote.createSocialQuote).not.toHaveBeenCalled();
    expect(mocks.social.releaseDeletedCommunityCopies).not.toHaveBeenCalled();
  });
  it("creates a free social quote, generates its post, logs the add and returns the contract", async () => {
    mocks.repo.findVisibleById.mockResolvedValue(post());
    mocks.mapper.mapJsonToIds.mockResolvedValue(ids({ warnings: ["Created new country: \"Spain\""] }));
    const s = scope();
    const result = await communityPostService.addToSocial("c1", s);
    expect(result).toEqual({ postId: "d1", quoteId: "q1", alreadyAdded: false, generationFailed: false, warnings: ["Created new country: \"Spain\""] });
    expect(mocks.social.releaseDeletedCommunityCopies).toHaveBeenCalledWith("c1", s);
    // the Import Deal rule: the writer flag follows the caller's role (an agent cannot write operators)
    expect(mocks.mapper.mapJsonToIds).toHaveBeenCalledWith(expect.objectContaining({ tourOperator: "Jet2 Holidays", accommodation: "Hotel Sol" }), "o1", "u1", false);
    const [userId, payload, usedScope] = mocks.quote.createSocialQuote.mock.calls[0] as [string, Record<string, unknown>, Scope];
    expect(userId).toBe("u1");
    expect(usedScope).toBe(s);
    expect(payload).toMatchObject({
      holiday_type_id: "pt1", travel_date: "2027-06-01", adult: 2, sales_price: "998.00", price_per_person: "499.00", package_commission: "99.8",
      main_tour_operator_id: "to1", quote_ref: "https://deal", images: ["/api/v2/files/img?key=quote-images%2Fn.jpg"], quote_status: "quoted", not_for_social: false,
    });
    expect(payload).not.toHaveProperty("isFreeQuote");
    // exactly the keys the create endpoint gets for a scraper deal: nothing stray, created INACTIVE
    expect(Object.keys(payload).sort()).toEqual([
      "adult", "child", "childAges", "flight_meals", "holiday_type_id", "images", "infant", "is_active", "main_tour_operator_id", "not_for_social",
      "num_of_nights", "outboundFlight", "package_commission", "pets", "price_per_person", "primaryAccommodation", "quote_ref", "quote_status",
      "quote_type", "sales_price", "title", "transfer_type", "travel_date",
    ]);
    expect(payload.is_active).toBe(false);
    // photos stay out of the shared hotel / lodge libraries
    expect(mocks.quote.createSocialQuote.mock.calls[0][3]).toEqual({ linkImagesToInventory: false });
    expect(mocks.quote.getFreeQuoteCard).toHaveBeenCalledWith("q1", s, { includeInactive: true });
    expect(mocks.social.generateCommunityQuotePost).toHaveBeenCalledWith("q1", s, expect.objectContaining({ id: "c1" }), expect.objectContaining({ id: "q1" }));
    // the copy goes live only AFTER its stamped post exists
    expect(mocks.quote.activateFreeQuote).toHaveBeenCalledWith("q1", s);
    expect(mocks.social.generateCommunityQuotePost.mock.invocationCallOrder[0]).toBeLessThan(mocks.quote.activateFreeQuote.mock.invocationCallOrder[0]);
    expect(mocks.record).toHaveBeenCalledWith(
      expect.objectContaining({ orgId: "o1", userId: "u1" }), "community_post.added", expect.objectContaining({ id: "c1" }),
      { metadata: { postId: "d1", quoteId: "q1", generationFailed: false } },
    );
  });
  it("scraper deal: no rate set for the operator leaves commission 0 and adds one plain warning", async () => {
    mocks.repo.findVisibleById.mockResolvedValue(post());
    mocks.link.getOperatorCommission.mockResolvedValue({ name: "Jet2 Holidays", percentage: null });
    const result = await communityPostService.addToSocial("c1", scope());
    expect(mocks.quote.createSocialQuote.mock.calls[0][1]).toMatchObject({ package_commission: "0" });
    expect(result.warnings).toEqual(["No commission rate is set for Jet2 Holidays, so commission was left at 0."]);
  });
  it("scraper deal: no operator resolved leaves commission 0 with no extra warning and no rate lookup", async () => {
    mocks.repo.findVisibleById.mockResolvedValue(post());
    mocks.mapper.mapJsonToIds.mockResolvedValue(ids({ tourOperatorId: "" }));
    const result = await communityPostService.addToSocial("c1", scope());
    expect(mocks.quote.createSocialQuote.mock.calls[0][1]).toMatchObject({ package_commission: "0" });
    expect(mocks.link.getOperatorCommission).not.toHaveBeenCalled();
    expect(result.warnings).toEqual([]);
  });
  it("saved form: a null rate gives commission 0 plus the warning", async () => {
    mocks.repo.findVisibleById.mockResolvedValue(post({ form_values: { packageType: "pt1", tourOperatorId: "to9", price: 1500, commission: 120 } }));
    mocks.packageType.findById.mockResolvedValue({ id: "pt1", name: "Package Holiday" });
    mocks.link.isOperatorLinked.mockResolvedValue(true);
    mocks.link.getOperatorCommission.mockResolvedValue({ name: "Jet2 Holidays", percentage: null });
    const result = await communityPostService.addToSocial("c1", scope());
    expect(mocks.quote.createSocialQuote.mock.calls[0][1]).toMatchObject({ package_commission: "0" });
    expect(result.warnings).toEqual(["No commission rate is set for Jet2 Holidays, so commission was left at 0."]);
  });
  it("passes an admin's operator-writer flag to the mapper (auto-link) and reports AI trouble and skipped photos as warnings", async () => {
    mocks.repo.findVisibleById.mockResolvedValue(post());
    mocks.images.copyCommunityImagesToQuote.mockResolvedValue({ urls: [], skipped: 2 });
    mocks.social.generateCommunityQuotePost.mockResolvedValue({ deal: { id: "d1", quote_id: "q1" }, lostRace: false, generationFailed: true });
    const result = await communityPostService.addToSocial("c1", scope({ orgRole: "org_admin", orgRoles: ["org_admin"] }));
    expect(mocks.mapper.mapJsonToIds).toHaveBeenCalledWith(expect.anything(), "o1", "u1", true);
    expect(result.generationFailed).toBe(true);
    expect(result.warnings).toEqual(["2 photos could not be copied and were left out."]);
  });
  it("returns the existing copy for a repeat (a legacy general copy has no quote) without creating or logging", async () => {
    mocks.repo.findVisibleById.mockResolvedValue(post());
    mocks.social.findCommunityCopy.mockResolvedValue({ id: "d9", quote_id: "q9" });
    expect(await communityPostService.addToSocial("c1", scope())).toEqual({ postId: "d9", quoteId: "q9", alreadyAdded: true, generationFailed: false, warnings: [] });
    mocks.social.findCommunityCopy.mockResolvedValue({ id: "g9", quote_id: null });
    expect(await communityPostService.addToSocial("c1", scope())).toEqual({ postId: "g9", quoteId: null, alreadyAdded: true, generationFailed: false, warnings: [] });
    expect(mocks.quote.createSocialQuote).not.toHaveBeenCalled();
    expect(mocks.record).not.toHaveBeenCalled();
  });
  it("on a lost race discards its own quote and photo copies and answers with the winner", async () => {
    mocks.repo.findVisibleById.mockResolvedValue(post());
    mocks.social.generateCommunityQuotePost.mockResolvedValue({ deal: { id: "w1", quote_id: "qw" }, lostRace: true, generationFailed: false });
    const s = scope();
    expect(await communityPostService.addToSocial("c1", s)).toEqual({ postId: "w1", quoteId: "qw", alreadyAdded: true, generationFailed: false, warnings: [] });
    expect(mocks.quote.deleteQuote).toHaveBeenCalledWith("q1", s);
    expect(mocks.images.removeCopiedQuoteImages).toHaveBeenCalledWith(["/api/v2/files/img?key=quote-images%2Fn.jpg"]);
    expect(mocks.quote.activateFreeQuote).not.toHaveBeenCalled();
    expect(mocks.record).not.toHaveBeenCalled();
  });
  it("cleans up the photo copies when the quote cannot be created, and the quote too when the post cannot be made", async () => {
    mocks.repo.findVisibleById.mockResolvedValue(post());
    mocks.quote.createSocialQuote.mockRejectedValue(new Error("db"));
    await expect(communityPostService.addToSocial("c1", scope())).rejects.toThrow("db");
    expect(mocks.images.removeCopiedQuoteImages).toHaveBeenCalledTimes(1);
    expect(mocks.quote.deleteQuote).not.toHaveBeenCalled();
    mocks.quote.createSocialQuote.mockResolvedValue({ id: "q1" });
    mocks.social.generateCommunityQuotePost.mockRejectedValue(new Error("insert"));
    await expect(communityPostService.addToSocial("c1", scope())).rejects.toThrow("insert");
    expect(mocks.quote.deleteQuote).toHaveBeenCalledTimes(1);
    expect(mocks.images.removeCopiedQuoteImages).toHaveBeenCalledTimes(2);
    // the window: when the post cannot be made the copy never went live, and it is discarded
    expect(mocks.quote.activateFreeQuote).not.toHaveBeenCalled();
    expect(mocks.record).not.toHaveBeenCalled();
  });
  it("soft-deletes a stale never-activated copy through the quote service, then frees the slot, before adding again", async () => {
    mocks.repo.findVisibleById.mockResolvedValue(post());
    mocks.social.findStaleCommunityCopyQuoteIds.mockResolvedValue(["old1", "old2"]);
    const s = scope();
    const result = await communityPostService.addToSocial("c1", s);
    expect(mocks.social.findStaleCommunityCopyQuoteIds).toHaveBeenCalledWith("c1", s);
    expect(mocks.quote.deleteQuote).toHaveBeenNthCalledWith(1, "old1", s);
    expect(mocks.quote.deleteQuote).toHaveBeenNthCalledWith(2, "old2", s);
    expect(mocks.quote.deleteQuote.mock.invocationCallOrder[1]).toBeLessThan(mocks.social.releaseDeletedCommunityCopies.mock.invocationCallOrder[0]);
    expect(result.alreadyAdded).toBe(false);
  });
  it("still frees the slot and adds when discarding a stale copy fails", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    mocks.repo.findVisibleById.mockResolvedValue(post());
    mocks.social.findStaleCommunityCopyQuoteIds.mockResolvedValue(["old1"]);
    mocks.quote.deleteQuote.mockRejectedValueOnce(new Error("nope"));
    expect((await communityPostService.addToSocial("c1", scope())).alreadyAdded).toBe(false);
    expect(mocks.social.releaseDeletedCommunityCopies).toHaveBeenCalled();
  });
  it("does not look for stale copies when the shop already has a live one", async () => {
    mocks.repo.findVisibleById.mockResolvedValue(post());
    mocks.social.findCommunityCopy.mockResolvedValue({ id: "d9", quote_id: "q9" });
    await communityPostService.addToSocial("c1", scope());
    expect(mocks.social.findStaleCommunityCopyQuoteIds).not.toHaveBeenCalled();
  });
  it("discards the quote (and never reports success) when it cannot be activated", async () => {
    mocks.repo.findVisibleById.mockResolvedValue(post());
    mocks.quote.activateFreeQuote.mockRejectedValue(new Error("activate"));
    await expect(communityPostService.addToSocial("c1", scope())).rejects.toThrow("activate");
    expect(mocks.quote.deleteQuote).toHaveBeenCalledTimes(1);
    expect(mocks.record).not.toHaveBeenCalled();
  });
  it("fails clearly when the Package Holiday type is missing, and still cleans up the photo copies", async () => {
    mocks.repo.findVisibleById.mockResolvedValue(post());
    mocks.packageType.findByName.mockResolvedValue(null);
    await expect(communityPostService.addToSocial("c1", scope())).rejects.toMatchObject({ statusCode: 500 });
    expect(mocks.images.removeCopiedQuoteImages).toHaveBeenCalledTimes(1);
  });

  describe("a Deal finder post with a saved form", () => {
    const form = (over: Record<string, unknown> = {}) => ({
      packageType: "pt1", tourOperatorId: "to9", travelDate: "2027-01-01", nights: 10, passengersAdults: 2, passengersChildren: 1, price: 1500, commission: 120,
      leadSource: "SHOP", transfers: [{ cost: 5 }], tags: ["x"], ...over,
    });
    beforeEach(() => {
      mocks.packageType.findById.mockResolvedValue({ id: "pt1", name: "Package Holiday" });
      mocks.link.isOperatorLinked.mockResolvedValue(true);
    });
    it("builds the payload from the form: own prices, commission from the agency rate (form's 120 ignored), no extras/tags/lead source, travel date from the post", async () => {
      mocks.repo.findVisibleById.mockResolvedValue(post({ form_values: form() }));
      await communityPostService.addToSocial("c1", scope());
      const payload = mocks.quote.createSocialQuote.mock.calls[0][1] as Record<string, unknown>;
      expect(payload).toMatchObject({ travel_date: "2027-06-01", num_of_nights: 10, adult: 2, child: 1, sales_price: "1500", package_commission: "150", main_tour_operator_id: "to9", quote_status: "quoted" });
      expect(mocks.link.getOperatorCommission).toHaveBeenCalledWith("o1", "to9");
      expect(payload.transfers).toEqual([]);
      expect(payload).not.toHaveProperty("tags");
      expect(payload).not.toHaveProperty("lead_source");
      expect(mocks.mapper.mapJsonToIds).not.toHaveBeenCalled();
      // the form names its own holiday type, so Package Holiday is not looked up
      expect(mocks.packageType.findByName).not.toHaveBeenCalled();
      expect(Object.keys(payload)).not.toEqual(expect.arrayContaining(["country", "destination", "resort"]));
    });
    it("blanks an operator the agency has not linked for a non-writer, with a warning and no error", async () => {
      mocks.repo.findVisibleById.mockResolvedValue(post({ form_values: form() }));
      mocks.link.isOperatorLinked.mockResolvedValue(false);
      const result = await communityPostService.addToSocial("c1", scope());
      expect(mocks.link.ensureLinkForOrg).not.toHaveBeenCalled();
      expect(mocks.quote.createSocialQuote.mock.calls[0][1]).not.toHaveProperty("main_tour_operator_id", "to9");
      expect(result.warnings[0]).toContain("left blank");
    });
    it("auto-links it for an admin or branch manager", async () => {
      mocks.repo.findVisibleById.mockResolvedValue(post({ form_values: form() }));
      mocks.link.isOperatorLinked.mockResolvedValue(false);
      mocks.link.ensureLinkForOrg.mockResolvedValue({ created: true, linkId: "l1" });
      const result = await communityPostService.addToSocial("c1", scope({ orgRole: "branch_manager", orgRoles: ["branch_manager"] }));
      expect(mocks.link.ensureLinkForOrg).toHaveBeenCalledWith("o1", "to9", "u1", null);
      expect(mocks.quote.createSocialQuote.mock.calls[0][1]).toMatchObject({ main_tour_operator_id: "to9" });
      expect(result.warnings[0]).toContain("Added");
    });
    it("names the CATALOGUE operator (not the post's free text) in warnings, and says nothing when the link already existed", async () => {
      mocks.repo.findVisibleById.mockResolvedValue(post({ tour_operator: "free text", form_values: form() }));
      mocks.link.isOperatorLinked.mockResolvedValue(false);
      mocks.link.ensureLinkForOrg.mockResolvedValue({ created: true, linkId: "l1" });
      const admin = scope({ orgRole: "org_admin", orgRoles: ["org_admin"] });
      expect((await communityPostService.addToSocial("c1", admin)).warnings).toEqual(['Added "Jet2 Holidays" to your tour operators']);
      mocks.link.ensureLinkForOrg.mockResolvedValue({ created: false, linkId: "l1" });
      expect((await communityPostService.addToSocial("c1", admin)).warnings).toEqual([]);
      const agent = await communityPostService.addToSocial("c1", scope());
      expect(agent.warnings[0]).toContain('"Jet2 Holidays"');
    });
    describe("a saved form with no tour operator id (JSON import)", () => {
      const blank = () => post({ tour_operator: "easyJet holidays", form_values: form({ tourOperatorId: "" }) });
      it("resolves the post's operator name like a scraper deal: an admin or branch manager auto-links it", async () => {
        mocks.repo.findVisibleById.mockResolvedValue(blank());
        mocks.mapper.mapJsonToIds.mockResolvedValue({ tourOperatorId: "to5", warnings: ['Added "easyJet holidays" to your tour operators'] });
        const result = await communityPostService.addToSocial("c1", scope({ orgRole: "org_admin", orgRoles: ["org_admin"] }));
        expect(mocks.mapper.mapJsonToIds).toHaveBeenCalledWith({ tourOperator: "easyJet holidays" }, "o1", "u1", true);
        expect(mocks.quote.createSocialQuote.mock.calls[0][1]).toMatchObject({ main_tour_operator_id: "to5" });
        expect(result.warnings).toContain('Added "easyJet holidays" to your tour operators');
        expect(mocks.link.isOperatorLinked).not.toHaveBeenCalled();
      });
      it("leaves it blank with a warning for everyone else", async () => {
        mocks.repo.findVisibleById.mockResolvedValue(blank());
        mocks.mapper.mapJsonToIds.mockResolvedValue({ tourOperatorId: "", warnings: ["\"easyJet holidays\" isn't in your agency's tour operators. Ask an admin to add it on Tour Operators."] });
        const result = await communityPostService.addToSocial("c1", scope());
        expect(mocks.mapper.mapJsonToIds).toHaveBeenCalledWith({ tourOperator: "easyJet holidays" }, "o1", "u1", false);
        expect(mocks.quote.createSocialQuote.mock.calls[0][1]).not.toHaveProperty("main_tour_operator_id", "to5");
        expect(result.warnings[0]).toContain("isn't in your agency's tour operators");
      });
      it("does nothing when the post has no operator name either", async () => {
        mocks.repo.findVisibleById.mockResolvedValue(post({ tour_operator: null, form_values: form({ tourOperatorId: "" }) }));
        await communityPostService.addToSocial("c1", scope());
        expect(mocks.mapper.mapJsonToIds).not.toHaveBeenCalled();
      });
    });
    it("blanks an operator that is not in the catalogue", async () => {
      mocks.repo.findVisibleById.mockResolvedValue(post({ form_values: form({ tourOperatorId: "gone" }) }));
      mocks.link.isOperatorLinked.mockResolvedValue(false);
      const result = await communityPostService.addToSocial("c1", scope({ orgRole: "org_admin", orgRoles: ["org_admin"] }));
      expect(mocks.link.ensureLinkForOrg).not.toHaveBeenCalled();
      expect(result.warnings[0]).toContain("not in the catalogue");
    });
  });
});
describe("Super Admin", () => {
  it("lists with admin fields and never exposes an agency's copy id", async () => {
    mocks.repo.findAllPaginated.mockResolvedValue({
      rows: [row({ added_post_id: "leak?",  external_id: "e1", source: "ai-scraper", status: "hidden", content_updated_at: new Date("2026-12-02T00:00:00Z"), updated_at: new Date("2026-12-03T00:00:00Z"), added_count: 3, creator_name: "Dana Finder" })],
      total: 1,
    });
    const page = await communityPostService.adminList({ page: 1, pageSize: 24 });
    expect(page.items[0]).toMatchObject({ externalId: "e1", status: "hidden", addedCount: 3, creatorName: "Dana Finder", contentUpdatedAt: "2026-12-02T00:00:00.000Z", addedPostId: null });
  });
  it("words a withdrawn post refusal without naming the scraper", async () => {
    mocks.repo.findById.mockResolvedValue({ id: "c1", status: "withdrawn" });
    await expect(communityPostService.adminSetStatus("c1", "hidden")).rejects.toMatchObject({
      statusCode: 409,
      message: "This post was withdrawn at its source and cannot be changed here",
    });
  });
  it("refuses to unhide a hidden post that was also removed (withdrawal time set), but may still hide-keep it", async () => {
    mocks.repo.findById.mockResolvedValue({ id: "c1", status: "hidden", withdrawn_at: new Date("2026-12-02T00:00:00Z") });
    await expect(communityPostService.adminSetStatus("c1", "active")).rejects.toMatchObject({ statusCode: 409 });
    expect(mocks.repo.updateStatus).not.toHaveBeenCalled();
    await expect(communityPostService.adminSetStatus("c1", "hidden")).resolves.toEqual({ id: "c1", status: "hidden" });
  });
  it("hides and unhides, but never touches a withdrawn post", async () => {
    mocks.repo.findById.mockResolvedValue({ id: "c1", status: "active" });
    mocks.repo.updateStatus.mockResolvedValue({ id: "c1", status: "hidden" });
    expect(await communityPostService.adminSetStatus("c1", "hidden")).toEqual({ id: "c1", status: "hidden" });
    mocks.repo.findById.mockResolvedValue({ id: "c1", status: "withdrawn" });
    await expect(communityPostService.adminSetStatus("c1", "active")).rejects.toMatchObject({ statusCode: 409 });
    expect(mocks.repo.updateStatus).toHaveBeenCalledTimes(1);
    // withdrawn between the read and the conditional write: the UPDATE touches no row, also a 409
    mocks.repo.findById.mockResolvedValue({ id: "c1", status: "active" });
    mocks.repo.updateStatus.mockResolvedValue(null);
    await expect(communityPostService.adminSetStatus("c1", "hidden")).rejects.toMatchObject({ statusCode: 409 });
    mocks.repo.findById.mockResolvedValue(null);
    await expect(communityPostService.adminSetStatus("c1", "active")).rejects.toMatchObject({ statusCode: 404 });
  });
  it("is a no-op when the status is already set", async () => {
    mocks.repo.findById.mockResolvedValue({ id: "c1", status: "hidden" });
    await communityPostService.adminSetStatus("c1", "hidden");
    expect(mocks.repo.updateStatus).not.toHaveBeenCalled();
  });
});
