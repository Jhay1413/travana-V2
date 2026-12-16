import { describe, it, expect, vi, beforeEach } from "vitest";

const mocks = vi.hoisted(() => ({
  openaiCreate: vi.fn(),
  repo: {
    findCommunityCopyForSlot: vi.fn(),
    findOrganizationBrandingById: vi.fn(),
    createGeneral: vi.fn(),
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

import { socialPostService, communityPostTextInput } from "./social-post.service";
import type { Scope } from "../../utils/scope";
import type { CommunityPost } from "@shared/schema";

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
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubEnv("OPENAI_API_KEY", "test-key");
  vi.spyOn(console, "error").mockImplementation(() => undefined);
  mocks.repo.findCommunityCopyForSlot.mockResolvedValue(null);
  mocks.repo.findOrganizationBrandingById.mockResolvedValue({ name: "Acme", settings: { social: { phone: "0123 456" } } });
  mocks.repo.createGeneral.mockImplementation(async (d: Record<string, unknown>) => ({ id: "g1", ...d }));
  mocks.openaiCreate.mockResolvedValue({ choices: [{ message: { content: "Generated line" } }], usage: undefined });
});

describe("communityPostTextInput", () => {
  it("maps price and basis, drops .00 and omits a non-GBP price", () => {
    expect(communityPostTextInput(community())).toMatchObject({ price: "499", priceBasis: "pp", nights: 7, destination: "Spain", familySize: null });
    expect(communityPostTextInput(community({ price: "1200.50", price_basis: "total" }))).toMatchObject({ price: "1200.50", priceBasis: "total" });
    expect(communityPostTextInput(community({ currency: "EUR" })).price).toBeNull();
    expect(communityPostTextInput(community({ nights: null, destination: null })).nights).toBeNull();
  });
});

describe("socialPostService.createGeneralFromCommunity", () => {
  it("refuses homeworkers and callers with no agency or no shop", async () => {
    const hw = scope({ orgRole: "homeworker", orgRoles: ["homeworker"] });
    await expect(socialPostService.createGeneralFromCommunity(hw, community())).rejects.toMatchObject({ statusCode: 403 });
    await expect(socialPostService.createGeneralFromCommunity({ orgId: null }, community())).rejects.toMatchObject({ statusCode: 403 });
    await expect(socialPostService.createGeneralFromCommunity(scope({ branchId: null }), community())).rejects.toMatchObject({ statusCode: 403 });
    expect(mocks.repo.createGeneral).not.toHaveBeenCalled();
  });

  it("creates a stamped draft with generated text in the agency's branding and every photo ticked", async () => {
    const result = await socialPostService.createGeneralFromCommunity(scope(), community());
    expect(result).toMatchObject({ alreadyAdded: false, generationFailed: false });
    const data = mocks.repo.createGeneral.mock.calls[0][0] as Record<string, unknown> & { post: string };
    expect(data).toMatchObject({
      title: "Costa Escape", orgId: "org1", branchId: "b1", createdBy: "u1", communityPostId: "cp1", communitySourceContentAt: new Date("2026-12-01T10:00:00.123Z"),
      postImages: [{ url: "/api/v2/files/img?key=community-posts%2Fcp1%2Fa.jpg", selected: true }],
    });
    expect(data.post).toContain("Costa Escape");
    expect(data.post).toContain("7 Nights");
    expect(data.post).toContain("£499pp");
    expect(data.post).toContain("Generated line");
    expect(data.post).toContain("0123 456");
    expect(mocks.repo.findOrganizationBrandingById).toHaveBeenCalledWith("org1");
  });

  it("labels a total price without pp", async () => {
    await socialPostService.createGeneralFromCommunity(scope(), community({ price: "1200.00", price_basis: "total" }));
    const data = mocks.repo.createGeneral.mock.calls[0][0] as { post: string };
    expect(data.post).toContain("Total cost from £1200<br>");
    expect(data.post).not.toContain("£1200pp");
  });

  it("returns the copy the caller already has without creating another", async () => {
    mocks.repo.findCommunityCopyForSlot.mockResolvedValue({ id: "old" });
    const result = await socialPostService.createGeneralFromCommunity(scope(), community());
    expect(result).toMatchObject({ alreadyAdded: true });
    expect(result.deal.id).toBe("old");
    expect(mocks.repo.createGeneral).not.toHaveBeenCalled();
    expect(mocks.openaiCreate).not.toHaveBeenCalled();
  });

  it("still creates the draft from the fixed wording and reports it when the AI fails", async () => {
    mocks.openaiCreate.mockRejectedValue(new Error("boom"));
    const result = await socialPostService.createGeneralFromCommunity(scope(), community());
    expect(result.generationFailed).toBe(true);
    expect(mocks.repo.createGeneral).toHaveBeenCalledTimes(1);
    expect((mocks.repo.createGeneral.mock.calls[0][0] as { post: string }).post).toContain("Costa Escape");
  });

  it("creates a blank draft when the text cannot be built at all", async () => {
    mocks.repo.findOrganizationBrandingById.mockRejectedValue(new Error("db down"));
    const result = await socialPostService.createGeneralFromCommunity(scope(), community());
    expect(result.generationFailed).toBe(true);
    expect((mocks.repo.createGeneral.mock.calls[0][0] as { post: string }).post).toBe("");
  });

  it("answers a lost unique-violation race with the winner's copy", async () => {
    mocks.repo.createGeneral.mockRejectedValue(Object.assign(new Error("dup"), { code: "23505" }));
    mocks.repo.findCommunityCopyForSlot.mockResolvedValueOnce(null).mockResolvedValue({ id: "winner" });
    const result = await socialPostService.createGeneralFromCommunity(scope(), community());
    expect(result).toMatchObject({ alreadyAdded: true, generationFailed: false });
    expect(result.deal.id).toBe("winner");
    expect(mocks.repo.findCommunityCopyForSlot).toHaveBeenLastCalledWith("cp1", expect.objectContaining({ orgId: "org1", branchId: "b1" }));
  });

  it("rethrows any other insert failure", async () => {
    mocks.repo.createGeneral.mockRejectedValue(new Error("other"));
    await expect(socialPostService.createGeneralFromCommunity(scope(), community())).rejects.toThrow("other");
  });
});

describe("createGeneralFromCommunity by role", () => {
  it.each([
    ["org_admin", scope({ orgRole: "org_admin", orgRoles: ["org_admin"], branchId: null })],
    ["social_media_manager", scope({ orgRole: "social_media_manager", orgRoles: ["social_media_manager"], branchId: null })],
    ["branch_manager", scope({ orgRole: "branch_manager", orgRoles: ["branch_manager"] })],
    ["platform_admin acting inside an agency", scope({ orgRole: "platform_admin", orgRoles: ["platform_admin"], branchId: null, impersonating: true })],
  ])("%s can add, stamped with their own agency and shop slot", async (_name, s) => {
    const result = await socialPostService.createGeneralFromCommunity(s, community());
    expect(result.alreadyAdded).toBe(false);
    expect(mocks.repo.createGeneral).toHaveBeenCalledWith(expect.objectContaining({ orgId: "org1", branchId: s.branchId, communityPostId: "cp1" }));
    // the "already added?" question is asked for THEIR slot (the repository keys it on agency + shop), whatever the role
    expect(mocks.repo.findCommunityCopyForSlot).toHaveBeenCalledWith("cp1", s);
  });

  it("a platform admin with no agency in scope cannot add (and nothing is looked up or created)", async () => {
    const noOrg = { orgId: null } as never;
    await expect(socialPostService.createGeneralFromCommunity(noOrg, community())).rejects.toMatchObject({ statusCode: 403 });
    await expect(
      socialPostService.createGeneralFromCommunity(scope({ orgId: "", orgRole: "platform_admin", orgRoles: ["platform_admin"], branchId: null }), community()),
    ).rejects.toMatchObject({ statusCode: 403 });
    expect(mocks.repo.findCommunityCopyForSlot).not.toHaveBeenCalled();
    expect(mocks.repo.createGeneral).not.toHaveBeenCalled();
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
