import { describe, it, expect, vi, beforeEach } from "vitest";

const mocks = vi.hoisted(() => ({
  openaiCreate: vi.fn(),
  repo: {
    findCommunityCopyForSlot: vi.fn(),
    findStaleCommunityCopyQuoteIds: vi.fn(),
    releaseDeletedCommunityCopies: vi.fn(),
    findOrganizationBrandingById: vi.fn(),
    findPassengerCountsForQuote: vi.fn(),
    create: vi.fn(),
    findGeneralRowInScope: vi.fn(),
  },
}));

vi.mock("openai", () => ({ default: class { chat = { completions: { create: mocks.openaiCreate } }; } }));
vi.mock("./social-post.repository", () => ({ socialPostRepository: mocks.repo }));
vi.mock("../image-upscale/auto-upscale.service", () => ({ autoUpscaleService: {} }));
vi.mock("../../utils/only-socials", () => ({ LEGACY_DEFAULT_ACCOUNT_ID: 1 }));
vi.mock("../social-settings/social-settings.service", () => ({ socialSettingsService: {} }));
vi.mock("../../utils/image-storage", () => ({
  SOCIAL_MEDIA_KEY_PREFIX: "social-media/",
  s3KeyFromStoredUrl: () => null,
  publicImageKeyFromStoredUrl: () => null,
  isStoredProxyUrl: () => false,
  presignImageKey: vi.fn(),
}));
vi.mock("../quote/quote-image.service", () => ({ quoteImageService: {} }));
vi.mock("../usage/usage.service", () => ({ usageService: { recordAiUsage: vi.fn() } }));
vi.mock("../ai-embeddings/ai-embeddings.service", () => ({ aiEmbeddingsService: {} }));

import { socialPostService } from "./social-post.service";
import type { Scope } from "../../utils/scope";
import type { CommunityPost } from "@shared/schema";
import type { QuoteCardFieldsInput } from "@shared/social/quote-card-fields";

function scope(over: Partial<Scope> = {}): Scope {
  return { orgId: "org1", branchId: "b1", orgRole: "agent", orgRoles: ["agent"], userId: "u1", branchType: "shop", ownsHomeworkerBranch: false, ...over };
}

function community(over: Partial<CommunityPost> = {}): CommunityPost {
  return {
    id: "cp1", source: "ai-scraper", external_id: "x1", title: "Costa Escape", subtitle: null, destination: "Spain", country: "Spain",
    hotel_name: "Hotel Sol", tour_operator: "Jet2 Holidays", departure_airport: "Manchester", board_basis: "All Inclusive", nights: 7,
    travel_date: "2027-06-01", price: "499.00", price_basis: "pp", currency: "GBP", deal_url: null, hashtags: [],
    images: [{ url: "/api/v2/files/img?key=community-posts%2Fcp1%2Fa.jpg", sourceUrl: "https://x/a.jpg" }],
    status: "active", content_updated_at: new Date("2026-12-01T10:00:00.123Z"), source_updated_at: null, raw_payload: null, created_at: new Date(), updated_at: new Date(),
    ...over,
  } as CommunityPost;
}

function card(over: Partial<QuoteCardFieldsInput> = {}): QuoteCardFieldsInput {
  return {
    id: "q1", title: "Costa Escape", travel_date: "2027-06-01", quote_type: "manual", num_of_nights: 7, country_name: "Spain", destination_name: "Majorca",
    transfer_type: "None", sales_price: "998.00", price_per_person: "499.00", main_tour_operator_name: "Jet2 Holidays", departing_airport_name: "Manchester",
    accommodations: [{ accomodation_name: "Hotel Sol", board_basis_name: "All Inclusive" }], ...over,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubEnv("OPENAI_API_KEY", "test-key");
  vi.spyOn(console, "error").mockImplementation(() => undefined);
  mocks.repo.findCommunityCopyForSlot.mockResolvedValue(null);
  mocks.repo.findOrganizationBrandingById.mockResolvedValue({ name: "Acme", settings: { social: { phone: "0123 456" } } });
  mocks.repo.findPassengerCountsForQuote.mockResolvedValue({ adults: 2, children: 0 });
  mocks.repo.create.mockImplementation(async (d: Record<string, unknown>) => ({ id: "d1", ...d }));
  mocks.openaiCreate.mockResolvedValue({ choices: [{ message: { content: "Generated line" } }], usage: undefined });
});

describe("socialPostService.generateCommunityQuotePost", () => {
  it("refuses homeworkers and callers with no agency or no shop", async () => {
    const hw = scope({ orgRole: "homeworker", orgRoles: ["homeworker"] });
    await expect(socialPostService.generateCommunityQuotePost("q1", hw, community(), card())).rejects.toMatchObject({ statusCode: 403 });
    await expect(socialPostService.generateCommunityQuotePost("q1", { orgId: null }, community(), card())).rejects.toMatchObject({ statusCode: 403 });
    await expect(socialPostService.generateCommunityQuotePost("q1", scope({ branchId: null }), community(), card())).rejects.toMatchObject({ statusCode: 403 });
    expect(mocks.repo.create).not.toHaveBeenCalled();
  });

  it("is a 422 when the quote has no travel date", async () => {
    await expect(socialPostService.generateCommunityQuotePost("q1", scope(), community(), card({ travel_date: null }))).rejects.toMatchObject({ statusCode: 422 });
    expect(mocks.repo.create).not.toHaveBeenCalled();
  });

  it("generates the text like Generate post and inserts a STAMPED, quote-backed deal for the community slot", async () => {
    const result = await socialPostService.generateCommunityQuotePost("q1", scope(), community(), card());
    expect(result).toMatchObject({ lostRace: false, generationFailed: false });
    const data = mocks.repo.create.mock.calls[0][0] as Record<string, unknown> & { post: string };
    expect(data).toMatchObject({
      quote_id: "q1", org_id: "org1", branch_id: "b1", created_by: "u1", community_post_id: "cp1",
      community_source_content_at: new Date("2026-12-01T10:00:00.123Z"), title: "Costa Escape", hashtags: [],
    });
    expect(data.post).toContain("Costa Escape");
    expect(data.post).toContain("7 Nights");
    expect(data.post).toContain("£499.00pp");
    expect(data.post).not.toContain("None");
    expect(data.post).toContain("Generated line");
    expect(data.post).toContain("0123 456");
    expect(mocks.repo.findOrganizationBrandingById).toHaveBeenCalledWith("org1");
  });

  it("shows the family total for 2 adults + 1 or 2 children, as Generate post does", async () => {
    mocks.repo.findPassengerCountsForQuote.mockResolvedValue({ adults: 2, children: 2 });
    await socialPostService.generateCommunityQuotePost("q1", scope(), community(), card());
    expect((mocks.repo.create.mock.calls[0][0] as { post: string }).post).toContain("Total cost from £998.00 for a Family of 4");
  });

  it("stamps a shop-less caller (org admin) with a null shop", async () => {
    await socialPostService.generateCommunityQuotePost("q1", scope({ orgRole: "org_admin", orgRoles: ["org_admin"], branchId: null }), community(), card());
    expect(mocks.repo.create).toHaveBeenCalledWith(expect.objectContaining({ org_id: "org1", branch_id: null, created_by: "u1" }));
  });

  it("still creates the post from the fixed wording and reports it when the AI fails", async () => {
    mocks.openaiCreate.mockRejectedValue(new Error("boom"));
    const result = await socialPostService.generateCommunityQuotePost("q1", scope(), community(), card());
    expect(result.generationFailed).toBe(true);
    expect((mocks.repo.create.mock.calls[0][0] as { post: string }).post).toContain("Costa Escape");
  });

  it("creates a blank post when the text cannot be built at all", async () => {
    mocks.repo.findOrganizationBrandingById.mockRejectedValue(new Error("db down"));
    const result = await socialPostService.generateCommunityQuotePost("q1", scope(), community(), card());
    expect(result.generationFailed).toBe(true);
    expect(mocks.repo.create).toHaveBeenCalledWith(expect.objectContaining({ post: "", title: "Costa Escape", quote_id: "q1", community_post_id: "cp1" }));
  });

  it("answers a lost unique-violation race with the winner's deal and flags it", async () => {
    mocks.repo.create.mockRejectedValue(Object.assign(new Error("dup"), { code: "23505" }));
    mocks.repo.findCommunityCopyForSlot.mockResolvedValue({ id: "winner", quote_id: "qw" });
    const result = await socialPostService.generateCommunityQuotePost("q1", scope(), community(), card());
    expect(result).toMatchObject({ lostRace: true, generationFailed: false });
    expect(result.deal.id).toBe("winner");
    expect(mocks.repo.findCommunityCopyForSlot).toHaveBeenLastCalledWith("cp1", expect.objectContaining({ orgId: "org1", branchId: "b1" }));
  });

  it("rethrows any other insert failure", async () => {
    mocks.repo.create.mockRejectedValue(new Error("other"));
    await expect(socialPostService.generateCommunityQuotePost("q1", scope(), community(), card())).rejects.toThrow("other");
  });

  it.each([
    ["org_admin", scope({ orgRole: "org_admin", orgRoles: ["org_admin"], branchId: null })],
    ["social_media_manager", scope({ orgRole: "social_media_manager", orgRoles: ["social_media_manager"], branchId: null })],
    ["branch_manager", scope({ orgRole: "branch_manager", orgRoles: ["branch_manager"] })],
    ["platform_admin acting inside an agency", scope({ orgRole: "platform_admin", orgRoles: ["platform_admin"], branchId: null, impersonating: true })],
  ])("%s can generate, stamped with their own agency and shop slot", async (_name, s) => {
    await socialPostService.generateCommunityQuotePost("q1", s, community(), card());
    expect(mocks.repo.create).toHaveBeenCalledWith(expect.objectContaining({ org_id: "org1", branch_id: s.branchId, community_post_id: "cp1" }));
  });
});

describe("socialPostService community slot", () => {
  it("looks up the caller's own slot after the role gate (403 for homeworkers and callers with no agency)", async () => {
    mocks.repo.findCommunityCopyForSlot.mockResolvedValue({ id: "old", quote_id: "q9" });
    const s = scope();
    expect((await socialPostService.findCommunityCopy("cp1", s))?.id).toBe("old");
    expect(mocks.repo.findCommunityCopyForSlot).toHaveBeenCalledWith("cp1", s);
    await expect(socialPostService.findCommunityCopy("cp1", scope({ orgRole: "homeworker", orgRoles: ["homeworker"] }))).rejects.toMatchObject({ statusCode: 403 });
    await expect(socialPostService.findCommunityCopy("cp1", { orgId: null })).rejects.toMatchObject({ statusCode: 403 });
  });

  it("lists stale never-activated copies for the caller's own slot only, after the role gate", async () => {
    mocks.repo.findStaleCommunityCopyQuoteIds.mockResolvedValue(["q-old"]);
    const s = scope();
    expect(await socialPostService.findStaleCommunityCopyQuoteIds("cp1", s)).toEqual(["q-old"]);
    expect(mocks.repo.findStaleCommunityCopyQuoteIds).toHaveBeenCalledWith("cp1", s);
    await expect(socialPostService.findStaleCommunityCopyQuoteIds("cp1", scope({ orgRole: "homeworker", orgRoles: ["homeworker"] }))).rejects.toMatchObject({ statusCode: 403 });
  });

  it("frees the slot of copies whose quote was deleted, through the repository, for the caller's own slot", async () => {
    const s = scope();
    await socialPostService.releaseDeletedCommunityCopies("cp1", s);
    expect(mocks.repo.releaseDeletedCommunityCopies).toHaveBeenCalledWith("cp1", s);
  });
});

describe("socialPostService.getGeneralPost", () => {
  it("returns the list item shape including the community warning", async () => {
    mocks.repo.findGeneralRowInScope.mockResolvedValue({
      id: "g1", title: "t", post: "p", post_images: null, onlySocialsId: null, postSchedule: null, only_socials_targets: null,
      created_at: null, created_by: "u1", creator_name: "U", branch_id: "b1", branch_name: "Shop", community_post_id: "cp1", communitySourceWarning: "changed",
    });
    const item = await socialPostService.getGeneralPost("g1", scope());
    expect(item).toMatchObject({ id: "g1", isGeneralPost: true, status: "draft", communitySourceWarning: "changed" });
    expect(mocks.repo.findGeneralRowInScope).toHaveBeenCalledWith("g1", expect.objectContaining({ orgId: "org1" }));
  });

  it("is a 404 when out of scope", async () => {
    mocks.repo.findGeneralRowInScope.mockResolvedValue(null);
    await expect(socialPostService.getGeneralPost("g1", scope())).rejects.toMatchObject({ statusCode: 404 });
  });
});
