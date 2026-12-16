import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("../community-post-ingest/community-post-ingest.images", async () => {
  const actual = await vi.importActual<typeof import("../community-post-ingest/community-post-ingest.images")>("../community-post-ingest/community-post-ingest.images");
  return { ...actual, copyCommunityImage: vi.fn() };
});
vi.mock("../../utils/image-storage", async () => {
  const actual = await vi.importActual<typeof import("../../utils/image-storage")>("../../utils/image-storage");
  return { ...actual, copyPublicImageToPrefix: vi.fn() };
});

import { buildImageProxyUrl, copyPublicImageToPrefix } from "../../utils/image-storage";
import { copyCommunityImage } from "../community-post-ingest/community-post-ingest.images";
import { classifyDealFinderImage, resolveDealFinderImages } from "./deal-finder.images";

const proxy = (key: string) => buildImageProxyUrl(key);

beforeEach(() => {
  vi.clearAllMocks();
  vi.spyOn(console, "warn").mockImplementation(() => undefined);
});

describe("classifyDealFinderImage", () => {
  it("keeps our community-posts/ photos, copies other public photos, downloads external ones", () => {
    expect(classifyDealFinderImage(proxy("community-posts/uploads/u1/a.jpg"))).toBe("keep");
    expect(classifyDealFinderImage(proxy("community-posts/p1/a.jpg"))).toBe("keep");
    expect(classifyDealFinderImage(proxy("quote-images/1-a.jpg"))).toBe("s3-copy");
    expect(classifyDealFinderImage(proxy("social-media/o1/1-a.jpg"))).toBe("s3-copy");
    expect(classifyDealFinderImage("https://cdn.test/a.jpg")).toBe("external");
    expect(classifyDealFinderImage("http://cdn.test/a.jpg")).toBe("external");
  });

  it("refuses a public key that is not a gallery or social upload (logos, training files) with 400", () => {
    for (const key of ["tour-operator-logos/a.png", "training-assets/a.jpg", "training-videos/a.mp4", "training-thumbnails/a.jpg"]) {
      expect(() => classifyDealFinderImage(proxy(key)), key).toThrowError(expect.objectContaining({ statusCode: 400 }));
    }
  });

  it("refuses a proxy URL for a private key, data:, javascript: and relative paths with 400", () => {
    for (const bad of [proxy("client-files/1.pdf"), proxy("hr/doc.pdf"), "/api/v2/files/img?key=", "data:image/png;base64,AAAA", "javascript:alert(1)", "/uploads/a.png", "file:///etc/passwd"]) {
      expect(() => classifyDealFinderImage(bad), bad).toThrowError(expect.objectContaining({ statusCode: 400 }));
    }
  });
});

describe("resolveDealFinderImages", () => {
  it("keeps, S3-copies and downloads in the submitted order, storing the submitted address as sourceUrl", async () => {
    const kept = proxy("community-posts/uploads/u1/a.jpg");
    const fromQuote = proxy("quote-images/1-q.jpg");
    const copyInternal = vi.fn().mockResolvedValue(proxy("community-posts/post1/new.jpg"));
    const copyExternal = vi.fn().mockResolvedValue(proxy("community-posts/post1/ext.jpg"));
    const images = await resolveDealFinderImages("post1", [kept, fromQuote, "https://cdn.test/x.jpg"], [], { copyInternal, copyExternal });
    expect(images).toEqual([
      { url: kept, sourceUrl: kept },
      { url: proxy("community-posts/post1/new.jpg"), sourceUrl: fromQuote },
      { url: proxy("community-posts/post1/ext.jpg"), sourceUrl: "https://cdn.test/x.jpg" },
    ]);
    expect(copyInternal).toHaveBeenCalledWith("quote-images/1-q.jpg", "community-posts/post1");
    expect(copyExternal).toHaveBeenCalledWith("post1", "https://cdn.test/x.jpg");
  });

  it("reuses the stored copy when the same address is already on the post (an edit never copies twice)", async () => {
    const copyInternal = vi.fn();
    const copyExternal = vi.fn();
    const fromQuote = proxy("quote-images/1-q.jpg");
    const existing = [{ url: proxy("community-posts/post1/old.jpg"), sourceUrl: fromQuote }, { url: proxy("community-posts/post1/e.jpg"), sourceUrl: "https://cdn.test/x.jpg" }];
    const images = await resolveDealFinderImages("post1", ["https://cdn.test/x.jpg", fromQuote], existing, { copyInternal, copyExternal });
    expect(images.map((i) => i.url)).toEqual([proxy("community-posts/post1/e.jpg"), proxy("community-posts/post1/old.jpg")]);
    expect(copyInternal).not.toHaveBeenCalled();
    expect(copyExternal).not.toHaveBeenCalled();
  });

  it("refuses the whole list (400) when one entry is unusable, before copying anything", async () => {
    const copyExternal = vi.fn();
    await expect(
      resolveDealFinderImages("post1", ["https://cdn.test/x.jpg", "data:image/png;base64,AAAA"], [], { copyExternal }),
    ).rejects.toMatchObject({ statusCode: 400 });
    expect(copyExternal).not.toHaveBeenCalled();
  });

  it("skips a photo that cannot be copied instead of failing the save", async () => {
    const copyExternal = vi.fn().mockRejectedValue(new Error("Not an allowed image type"));
    const images = await resolveDealFinderImages("post1", ["https://cdn.test/x.jpg"], [], { copyExternal });
    expect(images).toEqual([]);
  });

  it("uses the SSRF-safe community copier and the S3 copy helper by default", async () => {
    vi.mocked(copyCommunityImage).mockResolvedValue(proxy("community-posts/post1/e.jpg"));
    vi.mocked(copyPublicImageToPrefix).mockResolvedValue(proxy("community-posts/post1/i.jpg"));
    const images = await resolveDealFinderImages("post1", ["https://cdn.test/x.jpg", proxy("hub-images/h.jpg")], []);
    expect(copyCommunityImage).toHaveBeenCalledWith("post1", "https://cdn.test/x.jpg");
    expect(copyPublicImageToPrefix).toHaveBeenCalledWith("hub-images/h.jpg", "community-posts/post1");
    expect(images).toHaveLength(2);
  });
});
