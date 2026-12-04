import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("./quote-image.repository", () => ({
  quoteImageRepository: {
    addImages: vi.fn(),
    getByQuoteId: vi.fn(),
    getImageUrl: vi.fn(),
    isSharedGalleryImage: vi.fn(),
    deleteImage: vi.fn(),
    isUrlReferenced: vi.fn(),
    setPrimaryImage: vi.fn(),
    reorder: vi.fn(),
    reorderByUrl: vi.fn(),
    replaceImageUrl: vi.fn(),
    setCoverByUrl: vi.fn(),
  },
}));
vi.mock("./quote.service", () => ({ newQuoteService: { isFreeQuote: vi.fn() } }));
vi.mock("./quote-access", () => ({ assertQuoteReadable: vi.fn(), assertQuoteWritable: vi.fn() }));
vi.mock("../../utils/image-storage", async () => {
  const actual = await vi.importActual<typeof import("../../utils/image-storage")>("../../utils/image-storage");
  return { ...actual, deleteImageByStoredUrl: vi.fn(), uploadImageToS3: vi.fn(), getPresignedPutUrl: vi.fn() };
});

import { quoteImageService } from "./quote-image.service";
import { quoteImageRepository } from "./quote-image.repository";
import { newQuoteService } from "./quote.service";
import { assertQuoteReadable, assertQuoteWritable } from "./quote-access";
import { deleteImageByStoredUrl, uploadImageToS3 } from "../../utils/image-storage";
import { AppError } from "../../utils/error-handler";

const SCOPE = { orgId: "org1", orgRole: "agent" } as never;
const OWN_PROXY = "/api/v2/files/img?key=quote-images%2F1-a.jpg";

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(assertQuoteWritable).mockResolvedValue(undefined);
  vi.mocked(assertQuoteReadable).mockResolvedValue(undefined);
  vi.mocked(deleteImageByStoredUrl).mockResolvedValue(undefined);
  vi.mocked(quoteImageRepository.isUrlReferenced).mockResolvedValue(false);
});

describe("quoteImageService scope", () => {
  const writes: Array<[string, () => Promise<unknown>]> = [
    ["addImages", () => quoteImageService.addImages("q1", ["https://x.test/a.jpg"], SCOPE)],
    ["deleteImage", () => quoteImageService.deleteImage("q1", "i1", SCOPE)],
    ["setPrimaryImage", () => quoteImageService.setPrimaryImage("q1", "i1", SCOPE)],
    ["reorderImages", () => quoteImageService.reorderImages("q1", { imageIds: ["i1"] }, SCOPE)],
    ["uploadFiles", () => quoteImageService.uploadFiles("q1", [{ originalname: "a.jpg" } as never], SCOPE)],
  ];

  for (const [name, call] of writes) {
    it(`${name} checks the shop-pinned write scope first and writes nothing when it refuses`, async () => {
      vi.mocked(assertQuoteWritable).mockRejectedValue(new AppError("This deal belongs to another shop", 403));
      await expect(call()).rejects.toMatchObject({ statusCode: 403 });
      expect(assertQuoteWritable).toHaveBeenCalledWith("q1", SCOPE);
      expect(quoteImageRepository.addImages).not.toHaveBeenCalled();
      expect(quoteImageRepository.deleteImage).not.toHaveBeenCalled();
      expect(quoteImageRepository.setPrimaryImage).not.toHaveBeenCalled();
      expect(quoteImageRepository.reorder).not.toHaveBeenCalled();
      expect(uploadImageToS3).not.toHaveBeenCalled();
    });
  }

  it("listing uses the record (read) scope", async () => {
    vi.mocked(quoteImageRepository.getByQuoteId).mockResolvedValue([] as never);
    await quoteImageService.getQuoteImages("q1", SCOPE);
    expect(assertQuoteReadable).toHaveBeenCalledWith("q1", SCOPE);
    expect(assertQuoteWritable).not.toHaveBeenCalled();
  });

  it("a read refusal returns nothing", async () => {
    vi.mocked(assertQuoteReadable).mockRejectedValue(new AppError("Quote not found", 404));
    await expect(quoteImageService.getQuoteImages("q1", SCOPE)).rejects.toMatchObject({ statusCode: 404 });
    expect(quoteImageRepository.getByQuoteId).not.toHaveBeenCalled();
  });
});

describe("quoteImageService.setCoverByUrl", () => {
  const gallery = [
    { id: "1", url: "a", isPrimary: true },
    { id: "2", url: "b", isPrimary: false },
  ] as never;
  const SMM = { orgId: "org1", orgRole: "social_media_manager" } as never;

  it("swaps the cover when the url is another of the quote's images, after the write-scope check", async () => {
    vi.mocked(quoteImageRepository.getByQuoteId).mockResolvedValue(gallery);
    vi.mocked(quoteImageRepository.setCoverByUrl).mockResolvedValue(true);
    expect(await quoteImageService.setCoverByUrl("q1", "b", SCOPE)).toBe("changed");
    expect(assertQuoteWritable).toHaveBeenCalledWith("q1", SCOPE);
    expect(quoteImageRepository.setCoverByUrl).toHaveBeenCalledWith("q1", "b");
  });

  it("writes nothing, and skips the scope check, when it already is the primary and first", async () => {
    vi.mocked(quoteImageRepository.getByQuoteId).mockResolvedValue(gallery);
    expect(await quoteImageService.setCoverByUrl("q1", "a", SCOPE)).toBe("unchanged");
    expect(quoteImageRepository.setCoverByUrl).not.toHaveBeenCalled();
    expect(assertQuoteWritable).not.toHaveBeenCalled();
  });

  it("moves a primary that is not at position 0 to the front", async () => {
    vi.mocked(quoteImageRepository.getByQuoteId).mockResolvedValue([
      { id: "1", url: "a", isPrimary: false },
      { id: "2", url: "b", isPrimary: true },
    ] as never);
    vi.mocked(quoteImageRepository.setCoverByUrl).mockResolvedValue(true);
    expect(await quoteImageService.setCoverByUrl("q1", "b", SCOPE)).toBe("changed");
    expect(quoteImageRepository.setCoverByUrl).toHaveBeenCalledWith("q1", "b");
  });

  it("flags the first image when none is flagged primary yet", async () => {
    vi.mocked(quoteImageRepository.getByQuoteId).mockResolvedValue([{ id: "1", url: "a", isPrimary: null }, { id: "2", url: "b", isPrimary: null }] as never);
    vi.mocked(quoteImageRepository.setCoverByUrl).mockResolvedValue(true);
    expect(await quoteImageService.setCoverByUrl("q1", "a", SCOPE)).toBe("changed");
  });

  it("leaves the quote alone for a url that is not one of its images", async () => {
    vi.mocked(quoteImageRepository.getByQuoteId).mockResolvedValue(gallery);
    expect(await quoteImageService.setCoverByUrl("q1", "https://elsewhere.test/z.jpg", SCOPE)).toBe("not-in-quote");
    expect(quoteImageRepository.setCoverByUrl).not.toHaveBeenCalled();
  });

  it("a quote with no images of its own is left alone", async () => {
    vi.mocked(quoteImageRepository.getByQuoteId).mockResolvedValue([] as never);
    expect(await quoteImageService.setCoverByUrl("q1", "a", SCOPE)).toBe("not-in-quote");
  });

  it("writes nothing when the write scope refuses", async () => {
    vi.mocked(quoteImageRepository.getByQuoteId).mockResolvedValue(gallery);
    vi.mocked(assertQuoteWritable).mockRejectedValue(new AppError("This deal belongs to another shop", 403));
    await expect(quoteImageService.setCoverByUrl("q1", "b", SCOPE)).rejects.toMatchObject({ statusCode: 403 });
    expect(quoteImageRepository.setCoverByUrl).not.toHaveBeenCalled();
  });

  it("a social media manager on a deal (non-free) quote: skipped, nothing written", async () => {
    vi.mocked(quoteImageRepository.getByQuoteId).mockResolvedValue(gallery);
    vi.mocked(newQuoteService.isFreeQuote).mockResolvedValue(false);
    expect(await quoteImageService.setCoverByUrl("q1", "b", SMM)).toBe("skipped");
    expect(newQuoteService.isFreeQuote).toHaveBeenCalledWith("q1", "org1");
    expect(quoteImageRepository.setCoverByUrl).not.toHaveBeenCalled();
  });

  it("a social media manager on a quote that cannot be resolved is skipped too", async () => {
    vi.mocked(quoteImageRepository.getByQuoteId).mockResolvedValue(gallery);
    vi.mocked(newQuoteService.isFreeQuote).mockResolvedValue(null);
    expect(await quoteImageService.setCoverByUrl("q1", "b", SMM)).toBe("skipped");
  });

  it("a social media manager on a free quote: swapped", async () => {
    vi.mocked(quoteImageRepository.getByQuoteId).mockResolvedValue(gallery);
    vi.mocked(newQuoteService.isFreeQuote).mockResolvedValue(true);
    vi.mocked(quoteImageRepository.setCoverByUrl).mockResolvedValue(true);
    expect(await quoteImageService.setCoverByUrl("q1", "b", SMM)).toBe("changed");
  });

  it("other roles are never checked for a free quote", async () => {
    vi.mocked(quoteImageRepository.getByQuoteId).mockResolvedValue(gallery);
    vi.mocked(quoteImageRepository.setCoverByUrl).mockResolvedValue(true);
    await quoteImageService.setCoverByUrl("q1", "b", SCOPE);
    expect(newQuoteService.isFreeQuote).not.toHaveBeenCalled();
  });
});

describe("quoteImageService.addImages url validation", () => {
  it("keeps the app's own images and http(s) links and drops a proxy url for a private key", async () => {
    vi.mocked(quoteImageRepository.addImages).mockResolvedValue([] as never);
    await quoteImageService.addImages("q1", [OWN_PROXY, "https://x.test/a.jpg", "/api/v2/files/img?key=client-files%2F1.pdf", "javascript:alert(1)"], SCOPE);
    expect(quoteImageRepository.addImages).toHaveBeenCalledWith("q1", [OWN_PROXY, "https://x.test/a.jpg"]);
  });

  it("400s when nothing valid is left", async () => {
    await expect(quoteImageService.addImages("q1", ["/api/v2/files/img?key=hr-documents%2Fx.pdf"], SCOPE)).rejects.toMatchObject({ statusCode: 400 });
  });
});

describe("quoteImageService.deleteImage and the shared hotel gallery", () => {
  it("refuses (400) to delete a shared accommodation / lodge gallery image and deletes nothing", async () => {
    vi.mocked(quoteImageRepository.getImageUrl).mockResolvedValue(null);
    vi.mocked(quoteImageRepository.isSharedGalleryImage).mockResolvedValue(true);
    await expect(quoteImageService.deleteImage("q1", "master-1", SCOPE)).rejects.toMatchObject({ statusCode: 400 });
    expect(quoteImageRepository.deleteImage).not.toHaveBeenCalled();
    expect(deleteImageByStoredUrl).not.toHaveBeenCalled();
  });

  it("deletes the quote's own image and removes the S3 object when nothing else references the url", async () => {
    vi.mocked(quoteImageRepository.getImageUrl).mockResolvedValue(OWN_PROXY);
    await quoteImageService.deleteImage("q1", "i1", SCOPE);
    expect(quoteImageRepository.deleteImage).toHaveBeenCalledWith("q1", "i1");
    expect(deleteImageByStoredUrl).toHaveBeenCalledWith(OWN_PROXY);
  });

  it("keeps the S3 object while another row still points at the url", async () => {
    vi.mocked(quoteImageRepository.getImageUrl).mockResolvedValue(OWN_PROXY);
    vi.mocked(quoteImageRepository.isUrlReferenced).mockResolvedValue(true);
    await quoteImageService.deleteImage("q1", "i1", SCOPE);
    expect(deleteImageByStoredUrl).not.toHaveBeenCalled();
  });

  it("removeOwnedImage (used by the quote edit form) skips a shared gallery image instead of failing the save", async () => {
    vi.mocked(quoteImageRepository.getImageUrl).mockResolvedValue(null);
    vi.mocked(quoteImageRepository.isSharedGalleryImage).mockResolvedValue(true);
    await expect(quoteImageService.removeOwnedImage("q1", "master-1")).resolves.toBe("shared");
    expect(quoteImageRepository.deleteImage).not.toHaveBeenCalled();
  });
});

describe("quoteImageService refuses social post uploads", () => {
  it("addImages drops a social-media/ url (it would otherwise be deletable from the gallery)", async () => {
    await expect(quoteImageService.addImages("q1", ["/api/v2/files/img?key=social-media%2Forg1%2F1-a.jpg"], SCOPE)).rejects.toMatchObject({ statusCode: 400 });
  });
});
