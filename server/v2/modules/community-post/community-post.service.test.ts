import { describe, it, expect, vi, beforeEach } from "vitest";

const mocks = vi.hoisted(() => ({
  repo: { findVisiblePaginated: vi.fn(), findVisibleRowById: vi.fn(), findVisibleById: vi.fn(), findById: vi.fn(), findAllPaginated: vi.fn(), updateStatus: vi.fn() },
  create: vi.fn(),
  record: vi.fn(),
}));
vi.mock("./community-post.repository", () => ({ communityPostRepository: mocks.repo }));
vi.mock("../social-post/social-post.service", () => ({ socialPostService: { createGeneralFromCommunity: mocks.create } }));
vi.mock("../activity-log/activity-log.service", () => ({ activityLogService: { recordEntity: mocks.record } }));

import { communityPostService } from "./community-post.service";
import type { Scope } from "../../utils/scope";

const scope = (over: Partial<Scope> = {}): Scope => ({ orgId: "o1", branchId: "b1", orgRole: "agent", orgRoles: ["agent"], userId: "u1", branchType: "shop", ownsHomeworkerBranch: false, ...over });
const row = (over: Record<string, unknown> = {}) => ({
  id: "c1", title: "T", subtitle: null, destination: "Spain", country: null, hotel_name: "H", tour_operator: null, departure_airport: null, board_basis: null,
  nights: 7, travel_date: "2027-06-01", price: "499.00", price_basis: "pp", currency: "GBP", deal_url: null,
  images: [{ url: "/u", sourceUrl: "https://x/a.jpg" }], created_at: new Date("2026-12-01T10:00:00Z"), added_post_id: null, ...over,
});

beforeEach(() => vi.clearAllMocks());

describe("list and get", () => {
  it("maps rows to the staff item shape (no sourceUrl, ISO createdAt) and passes the scope", async () => {
    mocks.repo.findVisiblePaginated.mockResolvedValue({ rows: [row({ added_post_id: "g1" })], total: 1 });
    const s = scope();
    const page = await communityPostService.list({ page: 1, pageSize: 24, added: "all" }, s);
    expect(mocks.repo.findVisiblePaginated).toHaveBeenCalledWith({ page: 1, pageSize: 24, added: "all" }, s);
    expect(page).toEqual({
      total: 1, page: 1, pageSize: 24,
      items: [{
        id: "c1", title: "T", subtitle: null, destination: "Spain", country: null, hotelName: "H", tourOperator: null, departureAirport: null, boardBasis: null,
        nights: 7, travelDate: "2027-06-01", price: "499.00", priceBasis: "pp", currency: "GBP", dealUrl: null, images: [{ url: "/u" }],
        createdAt: "2026-12-01T10:00:00.000Z", addedPostId: "g1",
      }],
    });
  });
  it("404s a post that is hidden, withdrawn, past or unknown", async () => {
    mocks.repo.findVisibleRowById.mockResolvedValue(null);
    await expect(communityPostService.getById("c1", scope())).rejects.toMatchObject({ statusCode: 404 });
  });
});

describe("addToSocial", () => {
  it("hands the caller's own scope to the social post service, which applies the role/agency/shop rules (403s surface as they are)", async () => {
    mocks.repo.findVisibleById.mockResolvedValue({ id: "c1", title: "T" });
    const refused = Object.assign(new Error("You do not have permission to create general posts"), { statusCode: 403 });
    mocks.create.mockRejectedValue(refused);
    const s = scope({ orgRole: "homeworker", orgRoles: ["homeworker"] });
    await expect(communityPostService.addToSocial("c1", s)).rejects.toBe(refused);
    expect(mocks.create).toHaveBeenCalledWith(s, { id: "c1", title: "T" });
    expect(mocks.record).not.toHaveBeenCalled();
  });
  it("404s a hidden or past post", async () => {
    mocks.repo.findVisibleById.mockResolvedValue(null);
    await expect(communityPostService.addToSocial("c1", scope())).rejects.toMatchObject({ statusCode: 404 });
    expect(mocks.create).not.toHaveBeenCalled();
  });
  it("creates, reports and logs community_post.added", async () => {
    mocks.repo.findVisibleById.mockResolvedValue({ id: "c1", title: "T" });
    mocks.create.mockResolvedValue({ deal: { id: "g1" }, alreadyAdded: false, generationFailed: false });
    expect(await communityPostService.addToSocial("c1", scope())).toEqual({ postId: "g1", alreadyAdded: false, generationFailed: false });
    expect(mocks.record).toHaveBeenCalledWith(expect.objectContaining({ orgId: "o1", userId: "u1" }), "community_post.added", expect.objectContaining({ id: "c1" }), expect.anything());
  });
  it("returns the existing post for a repeat without logging again", async () => {
    mocks.repo.findVisibleById.mockResolvedValue({ id: "c1", title: "T" });
    mocks.create.mockResolvedValue({ deal: { id: "g1" }, alreadyAdded: true, generationFailed: false });
    expect(await communityPostService.addToSocial("c1", scope())).toEqual({ postId: "g1", alreadyAdded: true, generationFailed: false });
    expect(mocks.record).not.toHaveBeenCalled();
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
