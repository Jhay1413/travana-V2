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
    findGeneralPaginated: vi.fn(),
    countGeneralByStatus: vi.fn(),
    deleteGeneral: vi.fn(),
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

import { socialPostService } from "./social-post.service";
import type { Scope } from "../../utils/scope";

function scope(over: Partial<Scope> = {}): Scope {
  return {
    orgId: "org1", branchId: "b1", orgRole: "agent", orgRoles: ["agent"],
    userId: "u1", branchType: "shop", ownsHomeworkerBranch: false, ...over,
  };
}
const AGENT = scope();
const general = { id: "g1", quote_id: null, org_id: "org1", branch_id: "b1", title: "", post: "hello", onlySocialsId: null, postSchedule: null };

beforeEach(() => {
  vi.clearAllMocks();
  mocks.repo.findById.mockResolvedValue(general);
  mocks.repo.findByIdWithOrg.mockResolvedValue({ id: "g1", quote_id: null, orgId: "org1", branchId: "b1" });
  mocks.repo.findGeneralInScope.mockResolvedValue(general);
  mocks.repo.deleteGeneral.mockResolvedValue(1);
});

describe("deleteGeneralPost", () => {
  it("deletes an unscheduled general post in scope", async () => {
    await socialPostService.deleteGeneralPost("g1", AGENT);
    expect(mocks.repo.deleteGeneral).toHaveBeenCalledWith("g1");
  });

  it("refuses a post that is scheduled or posted and tells the user to unschedule", async () => {
    mocks.repo.findById.mockResolvedValue({ ...general, onlySocialsId: "os-1" });
    await expect(socialPostService.deleteGeneralPost("g1", AGENT)).rejects.toMatchObject({ statusCode: 400, message: expect.stringContaining("Unschedule") });
    expect(mocks.repo.deleteGeneral).not.toHaveBeenCalled();
  });

  it("refuses a quote-backed post", async () => {
    mocks.repo.findById.mockResolvedValue({ ...general, quote_id: "q1" });
    mocks.repo.findByIdWithOrg.mockResolvedValue({ id: "g1", quote_id: "q1", orgId: "org1", branchId: "b1" });
    mocks.repo.quoteBelongsToOrg.mockResolvedValue(true);
    await expect(socialPostService.deleteGeneralPost("g1", AGENT)).rejects.toMatchObject({ statusCode: 400 });
    expect(mocks.repo.deleteGeneral).not.toHaveBeenCalled();
  });

  it("answers 404 for another agency", async () => {
    mocks.repo.findByIdWithOrg.mockResolvedValue({ id: "g1", quote_id: null, orgId: "other", branchId: "b9" });
    await expect(socialPostService.deleteGeneralPost("g1", AGENT)).rejects.toMatchObject({ statusCode: 404 });
    expect(mocks.repo.deleteGeneral).not.toHaveBeenCalled();
  });

  it("answers 404 for another shop (not visible in scope)", async () => {
    mocks.repo.findGeneralInScope.mockResolvedValue(null);
    await expect(socialPostService.deleteGeneralPost("g1", AGENT)).rejects.toMatchObject({ statusCode: 404 });
    expect(mocks.repo.deleteGeneral).not.toHaveBeenCalled();
  });

  it("answers 404 for an unknown id", async () => {
    mocks.repo.findById.mockResolvedValue(undefined);
    await expect(socialPostService.deleteGeneralPost("g1", AGENT)).rejects.toMatchObject({ statusCode: 404 });
  });
});

describe("deleteGeneralPost race with a schedule", () => {
  it("answers 409 when the conditional delete affects no row after the scope check passed", async () => {
    mocks.repo.deleteGeneral.mockResolvedValue(0);
    await expect(socialPostService.deleteGeneralPost("g1", AGENT)).rejects.toMatchObject({ statusCode: 409 });
  });
});
