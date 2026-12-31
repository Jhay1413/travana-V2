import { describe, it, expect, vi, beforeEach } from "vitest";

const mocks = vi.hoisted(() => ({
  prepareImagesForPost: vi.fn(),
  uploadMediaFromUrl: vi.fn(),
  uploadOnlySocialsMedia: vi.fn(),
  scheduleOnlySocialsPost: vi.fn(),
  rescheduleOnlySocialsPost: vi.fn(),
  fetchOnlySocialsPost: vi.fn(),
  listAccounts: vi.fn(),
  setCoverByUrl: vi.fn(),
  recordUsage: vi.fn(),
  removeUsage: vi.fn(),
  repo: {
    findById: vi.fn(),
    update: vi.fn(),
    findOrgIdForQuote: vi.fn(),
    findPrimaryAccommodationNameForQuote: vi.fn(),
    findPassengerCountsForQuote: vi.fn(),
    isTestTransactionForQuote: vi.fn(),
    findOrganizationBrandingById: vi.fn(),
    create: vi.fn(),
    findByIdWithOrg: vi.fn(),
    quoteBelongsToOrg: vi.fn(),
    findByQuoteId: vi.fn(),
    isGeneralPostId: vi.fn(),
  },
}));

vi.mock("../image-upscale/auto-upscale.service", () => ({
  autoUpscaleService: { prepareImagesForPost: mocks.prepareImagesForPost },
}));
vi.mock("./social-post.repository", () => ({ socialPostRepository: mocks.repo }));
vi.mock("../../utils/only-socials", () => ({
  scheduleOnlySocialsPost: mocks.scheduleOnlySocialsPost,
  rescheduleOnlySocialsPost: mocks.rescheduleOnlySocialsPost,
  deleteOnlySocialsPost: vi.fn(),
  uploadMultipleOnlySocialsMedia: vi.fn(),
  uploadOnlySocialsMedia: mocks.uploadOnlySocialsMedia,
  uploadMediaFromUrl: mocks.uploadMediaFromUrl,
  fetchOnlySocialsPost: mocks.fetchOnlySocialsPost,
  LEGACY_DEFAULT_ACCOUNT_ID: 81085,
}));
vi.mock("../social-settings/social-settings.service", () => ({
  socialSettingsService: { listAccounts: mocks.listAccounts },
}));
vi.mock("../../utils/image-storage", () => ({
  s3KeyFromStoredUrl: () => null,
  publicImageKeyFromStoredUrl: (url: string) => (url.startsWith("/api/v2/files/img?key=social-upscale") ? "social-upscale/x" : null),
  isStoredProxyUrl: (url: string) => url.startsWith("/api/v2/files/img?key="),
  presignImageKey: vi.fn(async (key: string) => `https://s3.test/${key}`),
}));
vi.mock("../quote/quote-image.service", () => ({ quoteImageService: { setCoverByUrl: mocks.setCoverByUrl } }));
vi.mock("../usage/usage.service", () => ({
  usageService: { recordUsage: mocks.recordUsage, removeUsageByDedupeKeys: mocks.removeUsage },
}));
vi.mock("../ai-embeddings/ai-embeddings.service", () => ({
  aiEmbeddingsService: { syncSource: vi.fn(), removeSourceById: vi.fn() },
}));

import { toOnlySocialsBody } from "@shared/social-post-body";
import { AppError } from "../../utils/error-handler";
import {
  buildOrgSocialContact,
  familySize,
  formatPostHTML,
  resolveUploadableUrl,
  shortTourOperatorName,
  socialPostService,
  type PostDeal,
} from "./social-post.service";
import type { OrgSocialContact } from "./social-post.types";

const baseDeal: PostDeal = {
  title: "Sunny Escape",
  travelDate: "2026-08-01",
  nights: 7,
  boardBasis: "All Inclusive",
  departureAirport: "Manchester",
  luggageTransfers: "Luggage & transfers included",
  tourOperator: "Jet2holidays",
  price: "999",
};

const noContact: OrgSocialContact = {
  businessName: null,
  phone: null,
  website: null,
  instagramUrl: null,
};

describe("formatPostHTML contact block", () => {
  it("includes the org's own configured contact details", () => {
    const contact: OrgSocialContact = {
      businessName: "Acme Travel",
      phone: "01234 567890",
      website: "acmetravel.example",
      instagramUrl: "https://www.instagram.com/acmetravel/",
    };

    const html = formatPostHTML(baseDeal, "Book now", "Great resort", contact);

    expect(html).toContain("To Book");
    expect(html).toContain("01234 567890");
    expect(html).toContain("acmetravel.example");
    expect(html).toContain("https://www.instagram.com/acmetravel/");
  });

  it("omits the contact block entirely when the org has no contact details configured", () => {
    const html = formatPostHTML(baseDeal, "Book now", "Great resort", noContact);

    expect(html).not.toContain("To Book");
    expect(html).not.toContain("Private message");
    expect(html).not.toContain("Pop in and see us");
  });

  it("never falls back to another tenant's hardcoded contact details", () => {
    const withContact = formatPostHTML(baseDeal, "Book now", "Great resort", {
      businessName: "Acme Travel",
      phone: "01234 567890",
      website: "acmetravel.example",
      instagramUrl: null,
    });
    const withoutContact = formatPostHTML(baseDeal, "Book now", "Great resort", noContact);

    for (const html of [withContact, withoutContact]) {
      expect(html).not.toContain("0191 594 7999");
      expect(html).not.toContain("tinastraveldeals.co.uk");
      expect(html).not.toContain("instagram.com/tinastravel");
    }
  });
});

describe("formatPostHTML layout", () => {
  const contact: OrgSocialContact = {
    businessName: "Test Travel",
    phone: "0191 594 7999",
    website: "tinastraveldeals.co.uk",
    instagramUrl: null,
  };

  it("has no hashtag line and no tour operator emoji", () => {
    const html = formatPostHTML(baseDeal, "Book now", "Great resort", contact);
    expect(html).not.toContain("#");
    expect(html).not.toContain("🏢");
  });

  it("puts the shortened tour operator before the To Book section", () => {
    const html = formatPostHTML(baseDeal, "Book now", "Great resort", contact);
    expect(html).toContain("Jet2<br>");
    expect(html).not.toContain("Jet2holidays");
    expect(html.indexOf("Jet2<br>")).toBeLessThan(html.indexOf("To Book"));
    expect(html.trimEnd().endsWith("<br>")).toBe(true);
  });

  it("renders the To Book block in the expected format", () => {
    const html = formatPostHTML(baseDeal, "Book now", "Great resort", contact);
    const block = html.slice(html.indexOf("To Book"));
    expect(block.split("\n").map((l) => l.trim()).filter(Boolean)).toEqual([
      "To Book<br>",
      "☎️ Call us on 0191 594 7999<br>",
      "💬 Private message<br>",
      "📍 Pop in and see us<br>",
      "🌐 Visit our website: tinastraveldeals.co.uk<br>",
    ]);
    expect(html).toContain("<br>To Book<br>");
  });

  it("omits the To Book block when no contact details are configured", () => {
    const html = formatPostHTML(baseDeal, "Book now", "Great resort", noContact);
    expect(html).not.toContain("To Book");
  });
});

describe("familySize", () => {
  it.each([
    [2, 1, 3],
    [2, 2, 4],
    [2, 0, null],
    [2, 3, null],
    [1, 1, null],
    [3, 1, null],
    [null, 1, null],
    [2, null, null],
    [undefined, undefined, null],
  ])("familySize(%s adults, %s children) = %s", (adults, children, expected) => {
    expect(familySize(adults, children)).toBe(expected);
  });
});

describe("formatPostHTML family pricing", () => {
  it.each([3, 4] as const)("renders the total with a Family of %i line and no pp", (size) => {
    const html = formatPostHTML({ ...baseDeal, price: "3952.48", familySize: size }, "Book now", "Great resort", noContact);
    expect(html).toContain(`💸 Total cost from £3952.48 for a Family of ${size}<br>`);
    expect(html).not.toContain("pp<br>");
  });

  it("keeps the per-person line when there is no family size", () => {
    const html = formatPostHTML({ ...baseDeal, price: "988.12", familySize: null }, "Book now", "Great resort", noContact);
    expect(html).toContain("💸 Total cost from £988.12pp<br>");
    expect(html).not.toContain("Family of");
  });
});

describe("socialPostService.generatePost family pricing", () => {
  const params = {
    quoteId: "quote-1",
    title: "Sunny Escape",
    destination: "Spain",
    nights: 7,
    salesPrice: "3952.48",
    pricePerPerson: "988.12",
    travelDate: "2026-08-01",
  };

  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubEnv("OPENAI_API_KEY", "");
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    mocks.repo.isTestTransactionForQuote.mockResolvedValue(false);
    mocks.repo.findOrgIdForQuote.mockResolvedValue(null);
    mocks.repo.findOrganizationBrandingById.mockResolvedValue(null);
    mocks.repo.create.mockImplementation(async (data: Record<string, unknown>) => data);
  });

  it("updates the existing deal instead of creating a second one", async () => {
    mocks.repo.findPassengerCountsForQuote.mockResolvedValue({ adults: 2, children: 0 });
    mocks.repo.findByQuoteId.mockResolvedValue({ id: "deal-1", quote_id: "quote-1", onlySocialsId: 9 });
    mocks.repo.update.mockImplementation(async (_id: string, data: Record<string, unknown>) => ({ id: "deal-1", ...data }));

    await socialPostService.generatePost(params, { orgId: null });

    expect(mocks.repo.create).not.toHaveBeenCalled();
    expect(mocks.repo.update).toHaveBeenCalledTimes(1);
    const [id, data] = mocks.repo.update.mock.calls[0] as [string, Record<string, unknown>];
    expect(id).toBe("deal-1");
    expect(data).not.toHaveProperty("onlySocialsId");
    expect(data).not.toHaveProperty("postSchedule");
    expect(data).toMatchObject({ title: "Sunny Escape", nights: 7, price: "988.12" });
  });

  it("creates a deal when none exists for the quote", async () => {
    mocks.repo.findPassengerCountsForQuote.mockResolvedValue({ adults: 2, children: 0 });
    mocks.repo.findByQuoteId.mockResolvedValue(undefined);
    await socialPostService.generatePost(params, { orgId: null });
    expect(mocks.repo.update).not.toHaveBeenCalled();
    expect(mocks.repo.create).toHaveBeenCalledTimes(1);
  });

  it("uses the total price and Family of 4 for 2 adults + 2 children", async () => {
    mocks.repo.findPassengerCountsForQuote.mockResolvedValue({ adults: 2, children: 2 });
    await socialPostService.generatePost(params, { orgId: null });
    const saved = mocks.repo.create.mock.calls[0][0] as { post: string; price: string };
    expect(saved.post).toContain("💸 Total cost from £3952.48 for a Family of 4<br>");
    expect(saved.price).toBe("3952.48");
  });

  it("includes the To Book block when the resolved org (creator fallback) has a phone", async () => {
    mocks.repo.findPassengerCountsForQuote.mockResolvedValue({ adults: 2, children: 0 });
    mocks.repo.findOrgIdForQuote.mockResolvedValue("org-creator");
    mocks.repo.findOrganizationBrandingById.mockResolvedValue({ name: "Acme", settings: { profile: { phone: "0123" } } });
    await socialPostService.generatePost(params, { orgId: null });
    expect(mocks.repo.findOrganizationBrandingById).toHaveBeenCalledWith("org-creator");
    const saved = mocks.repo.create.mock.calls[0][0] as { post: string };
    expect(saved.post).toContain("To Book");
    expect(saved.post).toContain("0123");
  });

  it("omits the To Book block when the org has no contact details", async () => {
    mocks.repo.findPassengerCountsForQuote.mockResolvedValue({ adults: 2, children: 0 });
    mocks.repo.findOrgIdForQuote.mockResolvedValue("org-creator");
    mocks.repo.findOrganizationBrandingById.mockResolvedValue({ name: "Acme", settings: {} });
    await socialPostService.generatePost(params, { orgId: null });
    const saved = mocks.repo.create.mock.calls[0][0] as { post: string };
    expect(saved.post).not.toContain("To Book");
  });

  it("keeps per-person pricing for non-family quotes", async () => {
    mocks.repo.findPassengerCountsForQuote.mockResolvedValue({ adults: 2, children: 0 });
    await socialPostService.generatePost(params, { orgId: null });
    const saved = mocks.repo.create.mock.calls[0][0] as { post: string; price: string };
    expect(saved.post).toContain("💸 Total cost from £988.12pp<br>");
    expect(saved.price).toBe("988.12");
  });

  it("falls back to per-person when a family quote has no salesPrice", async () => {
    mocks.repo.findPassengerCountsForQuote.mockResolvedValue({ adults: 2, children: 1 });
    await socialPostService.generatePost({ ...params, salesPrice: undefined }, { orgId: null });
    const saved = mocks.repo.create.mock.calls[0][0] as { post: string; price: string };
    expect(saved.post).toContain("£988.12pp<br>");
    expect(saved.post).not.toContain("Family of");
  });
});

describe("shortTourOperatorName", () => {
  it.each(["easyJet", "Easyjet", "easyJet holidays", "EasyJet Holidays"])("shortens %s to Ejet", (name) => {
    expect(shortTourOperatorName(name)).toBe("Ejet");
  });

  it.each(["Jet2Holidays", "Jet2 Holidays", "jet2holidays", "Jet2holidays.com", "Jet2"])("shortens %s to Jet2", (name) => {
    expect(shortTourOperatorName(name)).toBe("Jet2");
  });

  it("returns other names trimmed and unchanged", () => {
    expect(shortTourOperatorName("  TUI  ")).toBe("TUI");
  });
});

const FB_TARGET = [{ accountId: 81085, platform: "facebook" }];
const FB_ACCOUNT = { id: 81085, name: "Apple Travel", username: null, image: null, platform: "facebook", authorized: true, selectable: true };

describe("socialPostService auto-upscale at schedule time", () => {
  const deal = { id: "deal-1", quote_id: "quote-1", post: "hello", onlySocialsId: "os-1" };
  const summary = {
    upscaled: [{ originalUrl: "https://a/1.jpg", resultUrl: "https://a/1-up.jpg", from: null, to: null }],
    skipped: [{ originalUrl: "https://a/2.jpg", reason: "failed" as const, message: "boom" }],
  };
  const keptFile = { originalname: "keep.jpg", mimetype: "image/jpeg" } as Express.Multer.File;

  beforeEach(() => {
    vi.clearAllMocks();
    vi.spyOn(console, "log").mockImplementation(() => undefined);
    mocks.repo.findById.mockResolvedValue(deal);
    mocks.repo.update.mockResolvedValue({ ...deal, onlySocialsId: "os-1" });
    mocks.repo.findOrgIdForQuote.mockResolvedValue(null);
    mocks.repo.findPrimaryAccommodationNameForQuote.mockResolvedValue(null);
    mocks.prepareImagesForPost.mockResolvedValue({
      imageUrls: ["https://a/1-up.jpg", "https://a/2.jpg"],
      files: [keptFile],
      ...summary,
    });
    mocks.uploadOnlySocialsMedia.mockResolvedValue({ id: "10" });
    mocks.uploadMediaFromUrl.mockResolvedValueOnce({ id: "11" }).mockResolvedValueOnce({ id: "12" });
    mocks.scheduleOnlySocialsPost.mockResolvedValue({ uuid: "os-1" });
    mocks.rescheduleOnlySocialsPost.mockResolvedValue({ success: true });
    mocks.listAccounts.mockReset().mockResolvedValue({ configured: true, accounts: [FB_ACCOUNT] });
  });

  it("reschedulePost saves the text with the new schedule and keeps the existing onlySocialsId", async () => {
    mocks.prepareImagesForPost.mockResolvedValue({ imageUrls: [], files: [], upscaled: [], skipped: [] });
    await socialPostService.reschedulePost(
      "deal-1", "2026-01-01T10:00:00Z", "2026-01-01T10:00:00", [3], [], "new text", [], { orgId: null },
    );
    const saved = mocks.repo.update.mock.calls[0][1] as Record<string, unknown>;
    expect(saved.post).toBe(toOnlySocialsBody("new text"));
    expect(saved.postSchedule).toEqual(new Date("2026-01-01T10:00:00Z"));
    expect("onlySocialsId" in saved).toBe(false);
  });

  it("reschedulePost leaves the stored text alone when no text is sent", async () => {
    mocks.prepareImagesForPost.mockResolvedValue({ imageUrls: [], files: [], upscaled: [], skipped: [] });
    await socialPostService.reschedulePost(
      "deal-1", "2026-01-01T10:00:00Z", "2026-01-01T10:00:00", [3], [], "", [], { orgId: null },
    );
    expect("post" in (mocks.repo.update.mock.calls[0][1] as Record<string, unknown>)).toBe(false);
  });

  it("reschedulePost saves nothing when the OnlySocials PUT fails", async () => {
    mocks.prepareImagesForPost.mockResolvedValue({ imageUrls: [], files: [], upscaled: [], skipped: [] });
    mocks.rescheduleOnlySocialsPost.mockRejectedValue(new AppError("boom", 500));
    await expect(
      socialPostService.reschedulePost("deal-1", "2026-01-01T10:00:00Z", "2026-01-01T10:00:00", [3], [], "new text", [], { orgId: null }),
    ).rejects.toMatchObject({ statusCode: 500 });
    expect(mocks.repo.update).not.toHaveBeenCalled();
  });

  it("schedulePost uploads the prepared files/urls and returns the auto-upscale summary", async () => {
    const original = { originalname: "orig.jpg" } as Express.Multer.File;
    const result = await socialPostService.schedulePost(
      "deal-1", "2026-01-01T10:00:00Z", "2026-01-01T10:00:00", [5], [original], ["https://a/1.jpg", "https://a/2.jpg"],
      { orgId: null },
    );

    expect(mocks.prepareImagesForPost).toHaveBeenCalledWith(
      expect.objectContaining({ quoteId: "quote-1", imageUrls: ["https://a/1.jpg", "https://a/2.jpg"], files: [original] }),
    );
    expect(mocks.uploadOnlySocialsMedia).toHaveBeenCalledWith(keptFile);
    expect(mocks.uploadMediaFromUrl).toHaveBeenNthCalledWith(1, "https://a/1-up.jpg");
    expect(mocks.uploadMediaFromUrl).toHaveBeenNthCalledWith(2, "https://a/2.jpg");
    expect(mocks.scheduleOnlySocialsPost).toHaveBeenCalledWith("2026-01-01T10:00:00", "hello", [5, 10, 11, 12], FB_TARGET);
    expect(result.autoUpscale).toEqual(summary);
  });

  it("reschedulePost uploads the prepared files/urls and returns the auto-upscale summary", async () => {
    const result = await socialPostService.reschedulePost(
      "deal-1", "2026-01-01T10:00:00Z", "2026-01-01T10:00:00", [], [], "new text", ["https://a/1.jpg", "https://a/2.jpg"],
      { orgId: null },
    );

    expect(mocks.uploadMediaFromUrl).toHaveBeenNthCalledWith(1, "https://a/1-up.jpg");
    expect(mocks.rescheduleOnlySocialsPost).toHaveBeenCalledWith("os-1", "2026-01-01T10:00:00", "new text", [10, 11, 12], FB_TARGET);
    expect(result.autoUpscale).toEqual(summary);
  });

  it("schedulePost sends the media ids in the requested imageOrder", async () => {
    const original = { originalname: "orig.jpg" } as Express.Multer.File;
    mocks.prepareImagesForPost.mockResolvedValue({
      imageUrls: ["https://a/1.jpg", "https://a/2.jpg"],
      files: [original],
      upscaled: [],
      skipped: [],
    });
    mocks.uploadMediaFromUrl.mockReset().mockResolvedValueOnce({ id: "11" }).mockResolvedValueOnce({ id: "12" });

    await socialPostService.schedulePost(
      "deal-1", "2026-01-01T10:00:00Z", "2026-01-01T10:00:00", [5], [original], ["https://a/1.jpg", "https://a/2.jpg"],
      { orgId: null }, ["url:1", "file:0", "existing:5", "url:0"],
    );

    // url:1 uploads first (id 11), then the file (10), the existing id 5, then url:0 (12).
    expect(mocks.scheduleOnlySocialsPost).toHaveBeenCalledWith("2026-01-01T10:00:00", "hello", [11, 10, 5, 12], FB_TARGET);
    expect(mocks.uploadMediaFromUrl).toHaveBeenNthCalledWith(1, "https://a/2.jpg");
  });

  it("reschedulePost applies the imageOrder to existing media too", async () => {
    mocks.prepareImagesForPost.mockResolvedValue({ imageUrls: [], files: [], upscaled: [], skipped: [] });

    await socialPostService.reschedulePost(
      "deal-1", "2026-01-01T10:00:00Z", "2026-01-01T10:00:00", [3, 4, 5], [], "text", [],
      { orgId: null }, ["existing:5", "existing:3", "existing:4"],
    );

    expect(mocks.rescheduleOnlySocialsPost).toHaveBeenCalledWith("os-1", "2026-01-01T10:00:00", "text", [5, 3, 4], FB_TARGET);
  });

  it("rejects an imageOrder that refers to an unknown existing image", async () => {
    mocks.prepareImagesForPost.mockResolvedValue({ imageUrls: [], files: [], upscaled: [], skipped: [] });

    await expect(
      socialPostService.reschedulePost(
        "deal-1", "2026-01-01T10:00:00Z", "2026-01-01T10:00:00", [3], [], "text", [], { orgId: null }, ["existing:9"],
      ),
    ).rejects.toThrow("unknown image");
    expect(mocks.rescheduleOnlySocialsPost).not.toHaveBeenCalled();
  });

  it("schedulePost rejects an invalid imageOrder before any upscale or upload work", async () => {
    await expect(
      socialPostService.schedulePost(
        "deal-1", "2026-01-01T10:00:00Z", "2026-01-01T10:00:00", [], [], [], { orgId: null }, ["file:3"],
      ),
    ).rejects.toMatchObject({ statusCode: 400 });
    expect(mocks.prepareImagesForPost).not.toHaveBeenCalled();
    expect(mocks.uploadOnlySocialsMedia).not.toHaveBeenCalled();
    expect(mocks.uploadMediaFromUrl).not.toHaveBeenCalled();
  });

  it("reschedulePost rejects an invalid imageOrder before any upscale or upload work", async () => {
    await expect(
      socialPostService.reschedulePost(
        "deal-1", "2026-01-01T10:00:00Z", "2026-01-01T10:00:00", [3], [], "text", [], { orgId: null }, ["existing:9"],
      ),
    ).rejects.toMatchObject({ statusCode: 400 });
    expect(mocks.prepareImagesForPost).not.toHaveBeenCalled();
    expect(mocks.uploadMediaFromUrl).not.toHaveBeenCalled();
  });
});

describe("buildOrgSocialContact phone fallback", () => {
  it("prefers settings.social.phone", () => {
    const c = buildOrgSocialContact({
      name: "Acme",
      settings: { social: { phone: "111" }, profile: { phone: "222" } },
    });
    expect(c.phone).toBe("111");
  });

  it("falls back to the trimmed settings.profile.phone", () => {
    const c = buildOrgSocialContact({ name: "Acme", settings: { profile: { phone: "  222  " } } });
    expect(c.phone).toBe("222");
  });

  it("is null when neither phone is set", () => {
    const c = buildOrgSocialContact({ name: "Acme", settings: { profile: { phone: "  " } } });
    expect(c.phone).toBeNull();
  });
});

describe("formatPostHTML line breaks", () => {
  it("is unchanged in meaning when normalised for OnlySocials, with no stray blanks for missing details", () => {
    const html = formatPostHTML({ ...baseDeal, boardBasis: null }, "Book now", "Why:<br>Great", noContact);
    const body = toOnlySocialsBody(html);
    expect(toOnlySocialsBody(body)).toBe(body);
    expect(body).toContain("🌙 7 Nights<br>\n✈️ Manchester");
    expect(body).toContain("<br>\n<br>\n");
    expect(body).not.toMatch(/\n\n/);
  });
});

describe("socialPostService shop/homeworker partition", () => {
  const SMM = {
    orgId: "org1", branchId: "b1", orgRole: "social_media_manager", orgRoles: ["social_media_manager"],
    userId: "u1", branchType: "shop", ownsHomeworkerBranch: false,
  } as never;

  beforeEach(() => {
    mocks.repo.findById.mockReset();
    mocks.repo.findByIdWithOrg.mockReset();
    mocks.repo.quoteBelongsToOrg.mockReset();
    mocks.repo.findByQuoteId.mockReset();
    mocks.repo.update.mockClear();
  });

  it("passes the caller scope to the quote check", async () => {
    mocks.repo.quoteBelongsToOrg.mockResolvedValue(true);
    mocks.repo.findByQuoteId.mockResolvedValue(null);
    await socialPostService.getTravelDealByQuoteId("q1", SMM);
    expect(mocks.repo.quoteBelongsToOrg).toHaveBeenCalledWith("q1", "org1", SMM);
  });

  it("hides a homeworker's quote from shop staff (404)", async () => {
    mocks.repo.quoteBelongsToOrg.mockResolvedValue(false);
    await expect(socialPostService.getTravelDealByQuoteId("q1", SMM)).rejects.toMatchObject({ statusCode: 404 });
  });

  it("hides a deal whose quote is in a homeworker branch (404)", async () => {
    mocks.repo.findById.mockResolvedValue({ id: "d1", quote_id: "q1" });
    mocks.repo.findByIdWithOrg.mockResolvedValue({ id: "d1", orgId: "org1" });
    mocks.repo.quoteBelongsToOrg.mockResolvedValue(false);
    await expect(socialPostService.updateTravelDeal("d1", {}, SMM)).rejects.toMatchObject({ statusCode: 404 });
    expect(mocks.repo.quoteBelongsToOrg).toHaveBeenCalledWith("q1", "org1", SMM);
    expect(mocks.repo.update).not.toHaveBeenCalled();
  });
});

describe("resolveUploadableUrl only signs public image keys", () => {
  it("presigns a public proxy key, passes external urls through, and refuses any other proxy key (400)", async () => {
    expect(await resolveUploadableUrl("/api/v2/files/img?key=social-upscale%2Fx")).toBe("https://s3.test/social-upscale/x");
    expect(await resolveUploadableUrl("https://cdn.test/a.jpg")).toBe("https://cdn.test/a.jpg");
    for (const url of ["/api/v2/files/img?key=client-files%2F1.pdf", "/api/v2/files/img?key=hr%2Fdoc.pdf", "/api/v2/files/img?key=%E0%A4%A"]) {
      await expect(resolveUploadableUrl(url), url).rejects.toMatchObject({ statusCode: 400 });
    }
  });
});

describe("socialPostService.updateTravelDeal saves the draft's photo list", () => {
  const list = [
    { url: "/api/v2/files/img?key=b", selected: true },
    { url: "/api/v2/files/img?key=a", selected: false },
  ];
  const draft = { id: "d1", quote_id: "q1", post: "hi", onlySocialsId: null, postSchedule: null };

  beforeEach(() => {
    mocks.repo.findById.mockReset();
    mocks.repo.update.mockReset();
    mocks.fetchOnlySocialsPost.mockReset();
    mocks.rescheduleOnlySocialsPost.mockReset();
    mocks.repo.findById.mockResolvedValue(draft);
    mocks.repo.update.mockImplementation(async (_id: string, data: object) => ({ ...draft, ...data }));
  });

  it("stores the list as post_images, order kept, without touching OnlySocials", async () => {
    const updated = await socialPostService.updateTravelDeal("d1", { postImages: list }, { orgId: null });
    expect(mocks.repo.update).toHaveBeenCalledWith("d1", { post_images: list });
    expect(updated.post_images).toEqual(list);
    expect(mocks.rescheduleOnlySocialsPost).not.toHaveBeenCalled();
  });

  it("saves text and photo list in one update", async () => {
    await socialPostService.updateTravelDeal("d1", { post: "new", postImages: list }, { orgId: null });
    expect(mocks.repo.update).toHaveBeenCalledWith("d1", expect.objectContaining({ post: expect.any(String), post_images: list }));
  });

  it("only forwards url and selected (no other keys reach the repository)", async () => {
    const dirty = [{ url: "/a", selected: true, extra: "x" }] as never;
    await socialPostService.updateTravelDeal("d1", { postImages: dirty }, { orgId: null });
    expect(mocks.repo.update).toHaveBeenCalledWith("d1", { post_images: [{ url: "/a", selected: true }] });
  });

  it("an empty list is saved (everything removed), not treated as 'nothing saved'", async () => {
    await socialPostService.updateTravelDeal("d1", { postImages: [] }, { orgId: null });
    expect(mocks.repo.update).toHaveBeenCalledWith("d1", { post_images: [] });
  });

  it("a scheduled post: saving only the list never pushes media or text to OnlySocials", async () => {
    mocks.repo.findById.mockResolvedValue({
      ...draft,
      onlySocialsId: "os-1",
      postSchedule: new Date(Date.now() + 86_400_000),
    });
    await socialPostService.updateTravelDeal("d1", { postImages: list }, { orgId: null });
    expect(mocks.fetchOnlySocialsPost).not.toHaveBeenCalled();
    expect(mocks.rescheduleOnlySocialsPost).not.toHaveBeenCalled();
    expect(mocks.repo.update).toHaveBeenCalledWith("d1", { post_images: list });
  });
});

describe("socialPostService.updateTravelDeal swaps the quote's cover with the post's cover", () => {
  const draft = { id: "d1", quote_id: "q1", post: "hi", onlySocialsId: null, postSchedule: null, post_images: null as unknown };
  const scope = { orgId: null };

  beforeEach(() => {
    mocks.repo.findById.mockReset();
    mocks.repo.update.mockReset();
    mocks.setCoverByUrl.mockReset();
    mocks.setCoverByUrl.mockResolvedValue("changed");
    mocks.repo.findById.mockResolvedValue(draft);
    mocks.repo.update.mockImplementation(async (_id: string, data: object) => ({ ...draft, ...data }));
  });

  const a = { url: "a", selected: true };
  const b = { url: "b", selected: true };

  it("swaps the quote cover when the new first ticked photo differs from the cover the editor loaded with", async () => {
    await socialPostService.updateTravelDeal("d1", { postImages: [{ url: "x", selected: false }, b, a], postImagesBaselineCover: "a" }, scope);
    expect(mocks.setCoverByUrl).toHaveBeenCalledWith("q1", "b", scope);
    expect(mocks.repo.update).toHaveBeenCalledWith("d1", expect.objectContaining({ post_images: expect.any(Array) }));
  });

  it("a null baseline (the editor loaded with no cover) still swaps to a newly ticked first photo", async () => {
    await socialPostService.updateTravelDeal("d1", { postImages: [a], postImagesBaselineCover: null }, scope);
    expect(mocks.setCoverByUrl).toHaveBeenCalledWith("q1", "a", scope);
  });

  it("baseline equal to the new cover: no write, even when the stored list's first photo differs", async () => {
    mocks.repo.findById.mockResolvedValue({ ...draft, post_images: [{ url: "gone", selected: true }, a] });
    await socialPostService.updateTravelDeal("d1", { postImages: [b, a], postImagesBaselineCover: "b" }, scope);
    expect(mocks.setCoverByUrl).not.toHaveBeenCalled();
    expect(mocks.repo.update).toHaveBeenCalled();
  });

  it("no baseline (an older client): never swaps", async () => {
    await socialPostService.updateTravelDeal("d1", { postImages: [a, b] }, scope);
    expect(mocks.setCoverByUrl).not.toHaveBeenCalled();
  });

  it("does not touch the quote when no photo is ticked, or the save carries no photo list", async () => {
    await socialPostService.updateTravelDeal("d1", { postImages: [{ url: "a", selected: false }], postImagesBaselineCover: "z" }, scope);
    await socialPostService.updateTravelDeal("d1", { post: "text only", postImagesBaselineCover: "z" }, scope);
    expect(mocks.setCoverByUrl).not.toHaveBeenCalled();
  });

  it("a refused cover write (e.g. 403) stops the whole save: nothing is written to the post", async () => {
    mocks.setCoverByUrl.mockRejectedValue(new AppError("Forbidden", 403));
    await expect(
      socialPostService.updateTravelDeal("d1", { post: "new", postImages: [a], postImagesBaselineCover: "z" }, scope),
    ).rejects.toMatchObject({ statusCode: 403 });
    expect(mocks.repo.update).not.toHaveBeenCalled();
  });

  it("a skipped or not-in-quote swap still saves the post list as normal", async () => {
    for (const outcome of ["not-in-quote", "skipped"]) {
      mocks.repo.update.mockClear();
      mocks.setCoverByUrl.mockResolvedValue(outcome);
      const list = [{ url: "https://elsewhere.test/z.jpg", selected: true }];
      await socialPostService.updateTravelDeal("d1", { postImages: list, postImagesBaselineCover: "z" }, scope);
      expect(mocks.repo.update).toHaveBeenCalledWith("d1", { post_images: list });
    }
  });
});

describe("socialPostService monthly usage", () => {
  const FUTURE = new Date(Date.now() + 86_400_000);
  const PAST = new Date(Date.now() - 86_400_000);
  const IG_ACCOUNT = { ...FB_ACCOUNT, id: 90001, platform: "instagram" };
  const IG_TARGET = { accountId: 90001, platform: "instagram" };
  const scope = { orgId: "org-1", userId: "user-1", branchId: "branch-1", orgRole: "org_admin", orgRoles: ["org_admin"] } as never;
  const deal = { id: "deal-1", quote_id: "quote-1", post: "hello", onlySocialsId: "os-1", postSchedule: FUTURE, only_socials_targets: FB_TARGET };
  const when = FUTURE.toISOString();
  const local = when.slice(0, 16);
  const schedule = (accountIds: number[], as: never = scope) =>
    socialPostService.schedulePost("deal-1", when, local, [1], [], [], as, undefined, accountIds);
  const reschedule = (accountIds: number[]) =>
    socialPostService.reschedulePost("deal-1", when, local, [1], [], "hello", [], scope, undefined, accountIds);
  const events = () => mocks.recordUsage.mock.calls.map((c) => c[0]);

  beforeEach(() => {
    vi.clearAllMocks();
    vi.spyOn(console, "log").mockImplementation(() => undefined);
    mocks.repo.findById.mockResolvedValue(deal);
    mocks.repo.findByIdWithOrg.mockResolvedValue({ id: "deal-1", orgId: "org-1" });
    mocks.repo.quoteBelongsToOrg.mockResolvedValue(true);
    mocks.repo.update.mockResolvedValue({ ...deal });
    mocks.repo.findOrgIdForQuote.mockResolvedValue(null);
    mocks.prepareImagesForPost.mockResolvedValue({ imageUrls: [], files: [], upscaled: [], skipped: [] });
    mocks.scheduleOnlySocialsPost.mockResolvedValue({ uuid: "os-1" });
    mocks.rescheduleOnlySocialsPost.mockResolvedValue({ success: true });
    mocks.listAccounts.mockReset().mockResolvedValue({ configured: true, accounts: [FB_ACCOUNT, IG_ACCOUNT] });
    mocks.recordUsage.mockResolvedValue(undefined);
    mocks.removeUsage.mockResolvedValue(undefined);
  });

  it("Facebook and Instagram count as two, each keyed by deal and account, for the user who scheduled", async () => {
    await schedule([81085, 90001]);
    await vi.waitFor(() => expect(mocks.recordUsage).toHaveBeenCalledTimes(2));
    const common = { orgId: "org-1", metric: "social", source: "manual", userId: "user-1", branchId: "branch-1" };
    expect(events()).toEqual([
      { ...common, type: "facebook", dedupeKey: "social:deal-1:81085" },
      { ...common, type: "instagram", dedupeKey: "social:deal-1:90001" },
    ]);
  });

  it("a trusted scope counts as automatic against the deal's agency", async () => {
    await schedule([81085], { orgId: null } as never);
    await vi.waitFor(() => expect(mocks.recordUsage).toHaveBeenCalledTimes(1));
    expect(events()[0]).toMatchObject({ orgId: "org-1", source: "auto", userId: null, branchId: null });
  });

  it("counts nothing when OnlySocials fails or the post cannot be saved", async () => {
    mocks.scheduleOnlySocialsPost.mockRejectedValueOnce(new Error("down"));
    await expect(schedule([81085])).rejects.toThrow("down");
    mocks.repo.update.mockResolvedValueOnce(undefined);
    await expect(schedule([81085])).rejects.toThrow();
    expect(mocks.recordUsage).not.toHaveBeenCalled();
  });

  it("rescheduling with an added account records it under the same keys and removes nothing", async () => {
    await reschedule([81085, 90001]);
    await vi.waitFor(() => expect(mocks.recordUsage).toHaveBeenCalledTimes(2));
    expect(events().map((e) => e.dedupeKey)).toEqual(["social:deal-1:81085", "social:deal-1:90001"]);
    expect(mocks.removeUsage).not.toHaveBeenCalled();
  });

  it("removes an account taken off a post that has not gone out", async () => {
    mocks.repo.findById.mockResolvedValue({ ...deal, only_socials_targets: [...FB_TARGET, IG_TARGET] });
    await reschedule([81085]);
    await vi.waitFor(() => expect(mocks.removeUsage).toHaveBeenCalledWith("org-1", "social", ["social:deal-1:90001"]));
  });

  it("keeps the count of a removed account once the post time has passed", async () => {
    mocks.repo.findById.mockResolvedValue({ ...deal, postSchedule: PAST, only_socials_targets: [...FB_TARGET, IG_TARGET] });
    await reschedule([81085]);
    await vi.waitFor(() => expect(mocks.recordUsage).toHaveBeenCalled());
    expect(mocks.removeUsage).not.toHaveBeenCalled();
  });

  it("deleting a future post removes its events", async () => {
    mocks.repo.findById.mockResolvedValue({ ...deal, only_socials_targets: [...FB_TARGET, IG_TARGET] });
    await socialPostService.deleteScheduledPost("deal-1", scope);
    await vi.waitFor(() =>
      expect(mocks.removeUsage).toHaveBeenCalledWith("org-1", "social", ["social:deal-1:81085", "social:deal-1:90001"]),
    );
  });

  it("deleting a post that already went out keeps it counted", async () => {
    mocks.repo.findById.mockResolvedValue({ ...deal, postSchedule: PAST });
    await socialPostService.deleteScheduledPost("deal-1", scope);
    expect(mocks.removeUsage).not.toHaveBeenCalled();
  });

  it("a recording failure never fails scheduling or deleting", async () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => undefined);
    mocks.recordUsage.mockRejectedValue(new Error("db"));
    mocks.removeUsage.mockRejectedValue(new Error("db"));
    await expect(schedule([81085])).resolves.toMatchObject({ deal: { id: "deal-1" } });
    await expect(socialPostService.deleteScheduledPost("deal-1", scope)).resolves.toMatchObject({ id: "deal-1" });
    await vi.waitFor(() => expect(error).toHaveBeenCalledTimes(2));
    error.mockRestore();
  });
});
