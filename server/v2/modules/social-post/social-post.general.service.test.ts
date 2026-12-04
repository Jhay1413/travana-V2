import { describe, it, expect, vi, beforeEach } from "vitest";

const mocks = vi.hoisted(() => ({
  prepareImagesForPost: vi.fn(),
  scheduleOnlySocialsPost: vi.fn(),
  rescheduleOnlySocialsPost: vi.fn(),
  deleteOnlySocialsPost: vi.fn(),
  fetchOnlySocialsPost: vi.fn(),
  uploadMediaFromUrl: vi.fn(),
  listAccounts: vi.fn(),
  setCoverByUrl: vi.fn(),
  syncSource: vi.fn(),
  removeSourceById: vi.fn(),
  repo: {
    findById: vi.fn(),
    update: vi.fn(),
    findOrgIdForQuote: vi.fn(),
    findPrimaryAccommodationNameForQuote: vi.fn(),
    findByIdWithOrg: vi.fn(),
    quoteBelongsToOrg: vi.fn(),
    findByQuoteId: vi.fn(),
    createGeneral: vi.fn(),
    findGeneralInScope: vi.fn(),
    isGeneralPostId: vi.fn(),
    findGeneralPaginated: vi.fn(),
    countGeneralByStatus: vi.fn(),
  },
}));

vi.mock("../image-upscale/auto-upscale.service", () => ({
  autoUpscaleService: { prepareImagesForPost: mocks.prepareImagesForPost },
}));
vi.mock("./social-post.repository", () => ({ socialPostRepository: mocks.repo }));
vi.mock("../../utils/only-socials", () => ({
  scheduleOnlySocialsPost: mocks.scheduleOnlySocialsPost,
  rescheduleOnlySocialsPost: mocks.rescheduleOnlySocialsPost,
  deleteOnlySocialsPost: mocks.deleteOnlySocialsPost,
  uploadMultipleOnlySocialsMedia: vi.fn(),
  uploadOnlySocialsMedia: vi.fn(),
  uploadMediaFromUrl: mocks.uploadMediaFromUrl,
  fetchOnlySocialsPost: mocks.fetchOnlySocialsPost,
  LEGACY_DEFAULT_ACCOUNT_ID: 81085,
}));
vi.mock("../social-settings/social-settings.service", () => ({
  socialSettingsService: { listAccounts: mocks.listAccounts, resolveDraftTargets: vi.fn() },
}));
vi.mock("../../utils/image-storage", () => ({
  SOCIAL_MEDIA_KEY_PREFIX: "social-media/",
  s3KeyFromStoredUrl: (url: string) => (url.startsWith("/api/v2/files/img?key=") ? decodeURIComponent(url.slice("/api/v2/files/img?key=".length)) : null),
  publicImageKeyFromStoredUrl: () => null,
  isStoredProxyUrl: (url: string) => url.startsWith("/api/v2/files/img?key="),
  presignImageKey: vi.fn(async (key: string) => `https://s3.test/${key}`),
}));
vi.mock("../quote/quote-image.service", () => ({ quoteImageService: { setCoverByUrl: mocks.setCoverByUrl } }));
vi.mock("../usage/usage.service", () => ({ usageService: {} }));
vi.mock("../ai-embeddings/ai-embeddings.service", () => ({
  aiEmbeddingsService: { syncSource: mocks.syncSource, removeSourceById: mocks.removeSourceById },
}));

import { socialPostService, deriveGeneralStatus } from "./social-post.service";
import type { Scope } from "../../utils/scope";

function scope(over: Partial<Scope> = {}): Scope {
  return {
    orgId: "org1", branchId: "b1", orgRole: "agent", orgRoles: ["agent"],
    userId: "u1", branchType: "shop", ownsHomeworkerBranch: false, ...over,
  };
}
const ADMIN = scope({ orgRole: "org_admin", orgRoles: ["org_admin"], branchId: null });
const SMM = scope({ orgRole: "social_media_manager", orgRoles: ["social_media_manager"] });
const AGENT = scope();
const BM = scope({ orgRole: "branch_manager", orgRoles: ["branch_manager"] });

const general = { id: "g1", quote_id: null, org_id: "org1", branch_id: "b1", title: "", post: "hello", onlySocialsId: null, postSchedule: null };
const FB = { id: 81085, selectable: true, platform: "facebook", name: "FB" };

beforeEach(() => {
  vi.clearAllMocks();
  vi.spyOn(console, "log").mockImplementation(() => undefined);
  mocks.repo.findById.mockResolvedValue(general);
  mocks.repo.isGeneralPostId.mockResolvedValue(false);
  mocks.deleteOnlySocialsPost.mockReset().mockResolvedValue(undefined);
  mocks.repo.findByIdWithOrg.mockResolvedValue({ id: "g1", quote_id: null, orgId: "org1", branchId: "b1" });
  mocks.repo.findGeneralInScope.mockResolvedValue(general);
  mocks.repo.update.mockImplementation(async (_id: string, data: Record<string, unknown>) => ({ ...general, ...data }));
  mocks.listAccounts.mockResolvedValue({ configured: true, accounts: [FB] });
  mocks.prepareImagesForPost.mockResolvedValue({ imageUrls: [], files: [], upscaled: [], skipped: [] });
  mocks.scheduleOnlySocialsPost.mockResolvedValue({ uuid: "os-1" });
  mocks.rescheduleOnlySocialsPost.mockResolvedValue({ success: true });
  mocks.uploadMediaFromUrl.mockResolvedValue({ id: "11" });
});

describe("createGeneralPost", () => {
  it("stamps org, branch and creator, with an empty body and the internal name when given", async () => {
    mocks.repo.createGeneral.mockResolvedValue(general);
    await socialPostService.createGeneralPost(AGENT, { title: "  Spring sale  " });
    expect(mocks.repo.createGeneral).toHaveBeenCalledWith({ title: "Spring sale", post: "", orgId: "org1", branchId: "b1", createdBy: "u1" });
  });

  it("stores an empty title when none is given", async () => {
    mocks.repo.createGeneral.mockResolvedValue(general);
    await socialPostService.createGeneralPost(SMM, {});
    expect(mocks.repo.createGeneral.mock.calls[0][0]).toMatchObject({ title: "", post: "" });
  });

  it("lets an org admin with no shop create (branch null)", async () => {
    mocks.repo.createGeneral.mockResolvedValue(general);
    await socialPostService.createGeneralPost(ADMIN, { post: "hi" });
    expect(mocks.repo.createGeneral.mock.calls[0][0]).toMatchObject({ orgId: "org1", branchId: null });
  });

  it("is refused with no agency in scope (trusted caller)", async () => {
    await expect(socialPostService.createGeneralPost({ orgId: null }, {})).rejects.toMatchObject({ statusCode: 403 });
    expect(mocks.repo.createGeneral).not.toHaveBeenCalled();
  });

  it("is refused for an agent or branch manager with no shop, and for homeworkers", async () => {
    await expect(socialPostService.createGeneralPost(scope({ branchId: null }), {})).rejects.toMatchObject({ statusCode: 403 });
    await expect(socialPostService.createGeneralPost(scope({ orgRole: "branch_manager", orgRoles: ["branch_manager"], branchId: null }), {})).rejects.toMatchObject({ statusCode: 403 });
    await expect(socialPostService.createGeneralPost(scope({ orgRole: "homeworker", orgRoles: ["homeworker"] }), {})).rejects.toMatchObject({ statusCode: 403 });
    expect(mocks.repo.createGeneral).not.toHaveBeenCalled();
  });
});

describe("scope on a general post", () => {
  it.each([["org admin", ADMIN], ["social media manager", SMM], ["agent", AGENT], ["branch manager", BM]])("%s who may see it can update it", async (_n, s) => {
    await expect(socialPostService.updateTravelDeal("g1", { post: "new" }, s)).resolves.toBeDefined();
    expect(mocks.repo.findGeneralInScope).toHaveBeenCalledWith("g1", s);
  });

  it("another org gets 404 and nothing is written", async () => {
    mocks.repo.findByIdWithOrg.mockResolvedValue({ id: "g1", quote_id: null, orgId: "other-org", branchId: "b1" });
    await expect(socialPostService.updateTravelDeal("g1", { post: "x" }, AGENT)).rejects.toMatchObject({ statusCode: 404 });
    expect(mocks.repo.update).not.toHaveBeenCalled();
  });

  it.each([["agent", AGENT], ["branch manager", BM]])("another shop gets 404 for an %s", async (_n, s) => {
    mocks.repo.findGeneralInScope.mockResolvedValue(null);
    await expect(socialPostService.updateTravelDeal("g1", { post: "x" }, s)).rejects.toMatchObject({ statusCode: 404 });
    await expect(socialPostService.getPostMedia("g1", s)).rejects.toMatchObject({ statusCode: 404 });
    await expect(socialPostService.deleteScheduledPost("g1", s)).rejects.toMatchObject({ statusCode: 404 });
    expect(mocks.repo.update).not.toHaveBeenCalled();
  });

  it("a platform admin acting without an org filter still reaches it", async () => {
    await expect(socialPostService.getPostMedia("g1", scope({ orgRole: "platform_admin", orgRoles: ["platform_admin"] }))).resolves.toEqual({ media: [], postContent: "" });
  });
});

describe("updating a general post", () => {
  it("saves the internal name and the photo list, never touching a quote cover or the embeddings", async () => {
    const images = [{ url: "https://cdn.test/a.jpg", selected: true }];
    const updated = await socialPostService.updateTravelDeal("g1", { title: "  Name ", postImages: images, postImagesBaselineCover: null }, AGENT);
    expect(mocks.repo.update).toHaveBeenCalledWith("g1", { title: "Name", post_images: images });
    expect(updated.title).toBe("Name");
    expect(mocks.setCoverByUrl).not.toHaveBeenCalled();
    expect(mocks.syncSource).not.toHaveBeenCalled();
  });

  it("refuses photos stored under another agency's upload prefix", async () => {
    const foreign = [{ url: "/api/v2/files/img?key=social-media%2Fother-org%2F1-a.jpg", selected: true }];
    await expect(socialPostService.updateTravelDeal("g1", { postImages: foreign }, AGENT)).rejects.toMatchObject({ statusCode: 400 });
    expect(mocks.repo.update).not.toHaveBeenCalled();
  });

  it("accepts photos under the post's own agency prefix", async () => {
    const own = [{ url: "/api/v2/files/img?key=social-media%2Forg1%2F1-a.jpg", selected: true }];
    await socialPostService.updateTravelDeal("g1", { postImages: own }, AGENT);
    expect(mocks.repo.update).toHaveBeenCalled();
  });

  it("refuses an internal name on a quote-backed post", async () => {
    mocks.repo.findById.mockResolvedValue({ ...general, id: "d1", quote_id: "q1" });
    mocks.repo.findByIdWithOrg.mockResolvedValue({ id: "d1", quote_id: "q1", orgId: "org1", branchId: "b1" });
    mocks.repo.quoteBelongsToOrg.mockResolvedValue(true);
    await expect(socialPostService.updateTravelDeal("d1", { title: "x" }, AGENT)).rejects.toMatchObject({ statusCode: 400 });
  });

  it("never syncs a scheduled general post into the deal embeddings", async () => {
    mocks.repo.findById.mockResolvedValue({ ...general, onlySocialsId: "os-1" });
    await socialPostService.updateTravelDeal("g1", { post: "edited" }, { orgId: null });
    expect(mocks.repo.findOrgIdForQuote).not.toHaveBeenCalled();
    expect(mocks.syncSource).not.toHaveBeenCalled();
  });
});

describe("scheduling a general post", () => {
  const sched = (files: never[] = [], urls: string[] = [], existing: number[] = []) =>
    socialPostService.schedulePost("g1", "2027-01-01T10:00:00Z", "2027-01-01T10:00:00", existing, files, urls, AGENT, undefined, [81085]);

  it("calls the upscaler with no quote and skips the embedding", async () => {
    await sched([], ["https://cdn.test/a.jpg"]);
    expect(mocks.prepareImagesForPost).toHaveBeenCalledWith(expect.objectContaining({ quoteId: null }));
    expect(mocks.scheduleOnlySocialsPost).toHaveBeenCalled();
    expect(mocks.syncSource).not.toHaveBeenCalled();
    expect(mocks.repo.findOrgIdForQuote).not.toHaveBeenCalled();
  });

  it("refuses a blank post with no photo before any upload", async () => {
    mocks.repo.findGeneralInScope.mockResolvedValue({ ...general, post: "" });
    mocks.repo.findById.mockResolvedValue({ ...general, post: "" });
    await expect(sched()).rejects.toMatchObject({ statusCode: 400 });
    expect(mocks.prepareImagesForPost).not.toHaveBeenCalled();
    expect(mocks.scheduleOnlySocialsPost).not.toHaveBeenCalled();
  });

  it("reschedule works and keeps the stored id", async () => {
    mocks.repo.findById.mockResolvedValue({ ...general, onlySocialsId: "os-1" });
    await socialPostService.reschedulePost("g1", "2027-01-02T10:00:00Z", "2027-01-02T10:00:00", [3], [], "new text", [], AGENT, undefined, [81085]);
    expect(mocks.prepareImagesForPost).toHaveBeenCalledWith(expect.objectContaining({ quoteId: null }));
    expect(mocks.rescheduleOnlySocialsPost).toHaveBeenCalled();
    expect(mocks.syncSource).not.toHaveBeenCalled();
  });

  it("delete un-schedules it on OnlySocials and clears the fields", async () => {
    mocks.repo.findById.mockResolvedValue({ ...general, onlySocialsId: "os-1" });
    await socialPostService.deleteScheduledPost("g1", AGENT);
    expect(mocks.deleteOnlySocialsPost).toHaveBeenCalledWith("os-1");
    expect(mocks.repo.update).toHaveBeenCalledWith("g1", { onlySocialsId: null, postSchedule: null });
  });

  it("get-media fetches the OnlySocials post once scheduled", async () => {
    mocks.repo.findById.mockResolvedValue({ ...general, onlySocialsId: "os-1" });
    mocks.fetchOnlySocialsPost.mockResolvedValue({ versions: [{ is_original: true, content: [{ body: "b", media: [{ id: 1 }] }] }] });
    await expect(socialPostService.getPostMedia("g1", AGENT)).resolves.toEqual({ media: [{ id: 1 }], postContent: "b" });
  });

  it("a scheduled-text edit pushes to OnlySocials first, still without embeddings", async () => {
    const future = new Date(Date.now() + 86_400_000);
    mocks.repo.findById.mockResolvedValue({ ...general, onlySocialsId: "os-1", postSchedule: future });
    mocks.fetchOnlySocialsPost.mockResolvedValue({ versions: [{ is_original: true, content: [{ body: "b", media: [] }] }] });
    await socialPostService.updateTravelDeal("g1", { post: "edited", postScheduleLocal: "2027-01-01T10:00" }, AGENT);
    expect(mocks.rescheduleOnlySocialsPost).toHaveBeenCalled();
    expect(mocks.syncSource).not.toHaveBeenCalled();
  });
});

describe("generatePost refuses a general post", () => {
  it("answers 400 when the given id is a general post (trusted caller)", async () => {
    mocks.repo.isGeneralPostId.mockResolvedValue(true);
    await expect(
      socialPostService.generatePost({ quoteId: "g1", title: "t", destination: "d", nights: 1, travelDate: "2027-01-01" }, { orgId: null }),
    ).rejects.toMatchObject({ statusCode: 400 });
    expect(mocks.repo.createGeneral).not.toHaveBeenCalled();
  });

  it("an org-scoped caller gets the normal 404 (it is not a quote of theirs)", async () => {
    mocks.repo.quoteBelongsToOrg.mockResolvedValue(false);
    await expect(
      socialPostService.generatePost({ quoteId: "g1", title: "t", destination: "d", nights: 1, travelDate: "2027-01-01" }, AGENT),
    ).rejects.toMatchObject({ statusCode: 404 });
  });
});

describe("listing general posts", () => {
  const row = (over: Record<string, unknown>) => ({ id: "x", title: "", post: "", post_images: null, onlySocialsId: null, postSchedule: null, only_socials_targets: null, created_at: new Date(), created_by: "u1", creator_name: "Ann", branch_id: "b1", branch_name: "Shop", ...over });

  it("derives draft, scheduled and posted from onlySocialsId and postSchedule", async () => {
    const future = new Date(Date.now() + 3_600_000);
    const past = new Date(Date.now() - 3_600_000);
    mocks.repo.findGeneralPaginated.mockResolvedValue({
      rows: [row({ id: "a" }), row({ id: "b", onlySocialsId: "os", postSchedule: future }), row({ id: "c", onlySocialsId: "os", postSchedule: past }), row({ id: "d", onlySocialsId: "os" })],
      total: 4,
    });
    const page = await socialPostService.listGeneralPosts({ page: 0, limit: 24 }, AGENT);
    expect(page.items.map((i) => i.status)).toEqual(["draft", "scheduled", "posted", "posted"]);
    expect(page.items.every((i) => i.isGeneralPost)).toBe(true);
    expect(page).toMatchObject({ page: 0, limit: 24, total: 4, hasMore: false });
  });

  it("reports hasMore when more rows remain, and passes the filters and scope through", async () => {
    mocks.repo.findGeneralPaginated.mockResolvedValue({ rows: [row({})], total: 50 });
    const filters = { page: 1, limit: 10, status: "draft" as const, search: "sale" };
    const page = await socialPostService.listGeneralPosts(filters, BM);
    expect(page.hasMore).toBe(true);
    expect(mocks.repo.findGeneralPaginated).toHaveBeenCalledWith(filters, BM);
  });

  it("returns the counts from the repository", async () => {
    const counts = { total: 3, draft: 1, scheduled: 1, posted: 1 };
    mocks.repo.countGeneralByStatus.mockResolvedValue(counts);
    await expect(socialPostService.getGeneralPostStatusCounts({ search: "x" }, SMM)).resolves.toEqual(counts);
    expect(mocks.repo.countGeneralByStatus).toHaveBeenCalledWith({ search: "x" }, SMM);
  });
});

describe("deriveGeneralStatus", () => {
  const now = new Date("2027-01-01T12:00:00Z");
  it("is draft without an OnlySocials id, scheduled at/after now, posted before now or with no time", () => {
    expect(deriveGeneralStatus({ onlySocialsId: null, postSchedule: null }, now)).toBe("draft");
    expect(deriveGeneralStatus({ onlySocialsId: "x", postSchedule: now }, now)).toBe("scheduled");
    expect(deriveGeneralStatus({ onlySocialsId: "x", postSchedule: new Date("2027-01-01T11:59:59Z") }, now)).toBe("posted");
    expect(deriveGeneralStatus({ onlySocialsId: "x", postSchedule: null }, now)).toBe("posted");
  });
});

describe("stored uploads must belong to the post's own agency (PATCH, schedule, reschedule; general and quote-backed)", () => {
  const OWN = "/api/v2/files/img?key=social-media%2Forg1%2F1-a.jpg";
  const FOREIGN = "/api/v2/files/img?key=social-media%2Forg-b%2F1-a.jpg";
  const quoteBacked = { ...general, id: "d1", quote_id: "q1", org_id: null, post: "hello" };

  function asQuoteBacked() {
    mocks.repo.findById.mockResolvedValue(quoteBacked);
    mocks.repo.findByIdWithOrg.mockResolvedValue({ id: "d1", quote_id: "q1", orgId: "org1", branchId: "b1" });
    mocks.repo.quoteBelongsToOrg.mockResolvedValue(true);
  }
  const patch = (id: string, url: string) => socialPostService.updateTravelDeal(id, { postImages: [{ url, selected: true }] }, AGENT);
  const schedule = (id: string, url: string) =>
    socialPostService.schedulePost(id, "2027-01-01T10:00:00Z", "2027-01-01T10:00:00", [], [], [url], AGENT, undefined, [81085]);
  const reschedule = (id: string, url: string) =>
    socialPostService.reschedulePost(id, "2027-01-01T10:00:00Z", "2027-01-01T10:00:00", [], [], "text", [url], AGENT, undefined, [81085]);

  for (const [label, setup, id] of [["general post", () => undefined, "g1"], ["quote-backed post", asQuoteBacked, "d1"]] as const) {
    it(`${label}: another agency's upload is refused on PATCH, schedule and reschedule, before anything is uploaded or written`, async () => {
      setup();
      mocks.repo.findById.mockResolvedValue({ ...(label === "general post" ? general : quoteBacked), onlySocialsId: "os-1" });
      await expect(patch(id, FOREIGN)).rejects.toMatchObject({ statusCode: 400 });
      await expect(schedule(id, FOREIGN)).rejects.toMatchObject({ statusCode: 400 });
      await expect(reschedule(id, FOREIGN)).rejects.toMatchObject({ statusCode: 400 });
      expect(mocks.repo.update).not.toHaveBeenCalled();
      expect(mocks.prepareImagesForPost).not.toHaveBeenCalled();
      expect(mocks.scheduleOnlySocialsPost).not.toHaveBeenCalled();
      expect(mocks.rescheduleOnlySocialsPost).not.toHaveBeenCalled();
    });

    it(`${label}: the agency's own upload is accepted on PATCH, schedule and reschedule`, async () => {
      setup();
      mocks.repo.findById.mockResolvedValue({ ...(label === "general post" ? general : quoteBacked), onlySocialsId: "os-1" });
      await expect(patch(id, OWN)).resolves.toBeDefined();
      await expect(schedule(id, OWN)).resolves.toBeDefined();
      await expect(reschedule(id, OWN)).resolves.toBeDefined();
    });
  }

  it("other prefixes and external links are untouched by the check", async () => {
    await expect(patch("g1", "https://cdn.test/a.jpg")).resolves.toBeDefined();
    await expect(patch("g1", "/api/v2/files/img?key=quote-images%2F1-a.jpg")).resolves.toBeDefined();
  });
});

describe("a general post deleted while it is being scheduled", () => {
  it("schedule removes the OnlySocials post it just made and answers 409", async () => {
    mocks.repo.update.mockResolvedValue(undefined);
    mocks.scheduleOnlySocialsPost.mockResolvedValue({ uuid: "os-new" });
    await expect(
      socialPostService.schedulePost("g1", "2027-01-01T10:00:00Z", "2027-01-01T10:00:00", [], [], ["https://cdn.test/a.jpg"], AGENT, undefined, [81085]),
    ).rejects.toMatchObject({ statusCode: 409 });
    expect(mocks.deleteOnlySocialsPost).toHaveBeenCalledWith("os-new");
    expect(mocks.syncSource).not.toHaveBeenCalled();
  });

  it("schedule still answers 409 when the clean-up itself fails", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    mocks.repo.update.mockResolvedValue(undefined);
    mocks.deleteOnlySocialsPost.mockRejectedValue(new Error("boom"));
    await expect(
      socialPostService.schedulePost("g1", "2027-01-01T10:00:00Z", "2027-01-01T10:00:00", [], [], ["https://cdn.test/a.jpg"], AGENT, undefined, [81085]),
    ).rejects.toMatchObject({ statusCode: 409 });
  });

  it("reschedule removes the OnlySocials post and answers 409 when the row is gone", async () => {
    mocks.repo.findById.mockResolvedValue({ ...general, onlySocialsId: "os-1" });
    mocks.repo.update.mockResolvedValue(undefined);
    await expect(
      socialPostService.reschedulePost("g1", "2027-01-02T10:00:00Z", "2027-01-02T10:00:00", [3], [], "text", [], AGENT, undefined, [81085]),
    ).rejects.toMatchObject({ statusCode: 409 });
    expect(mocks.deleteOnlySocialsPost).toHaveBeenCalledWith("os-1");
  });

  it("PATCH and unschedule answer 404 when the row is gone, never a 500", async () => {
    mocks.repo.update.mockResolvedValue(undefined);
    await expect(socialPostService.updateTravelDeal("g1", { post: "x" }, AGENT)).rejects.toMatchObject({ statusCode: 404 });
    mocks.repo.findById.mockResolvedValue({ ...general, onlySocialsId: "os-1" });
    await expect(socialPostService.deleteScheduledPost("g1", AGENT)).rejects.toMatchObject({ statusCode: 404 });
  });
});
