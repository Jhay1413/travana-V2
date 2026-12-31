import { describe, it, expect, vi } from "vitest";

const send = vi.hoisted(() => vi.fn());
vi.mock("../config/s3", () => ({ s3Client: { send }, S3_BUCKET: "bucket" }));

import {
  PUBLIC_IMAGE_KEY_PREFIXES,
  DEAL_IMAGE_KEY_PREFIXES,
  dealImageKeyFromStoredUrl,
  deleteImageByStoredUrl,
  isPublicImageKey,
  s3KeyFromStoredUrl,
  isAcceptableImageUrl,
  isAcceptableSocialImageUrl,
  normalizeAcceptableImageUrls,
  partitionAcceptableImageUrls,
  UNUSABLE_IMAGE_LABEL,
  buildImageProxyUrl,
  copyPublicImageToPrefix,
} from "./image-storage";

describe("public image key allow-list", () => {
  it("lists exactly the prefixes the app stores public images under", () => {
    expect([...DEAL_IMAGE_KEY_PREFIXES]).toEqual(["quote-images/", "booking-images/", "hub-images/", "social-upscale/", "image-upscale/"]);
    expect([...PUBLIC_IMAGE_KEY_PREFIXES]).toEqual([
      "quote-images/", "booking-images/", "hub-images/", "social-upscale/", "image-upscale/", "social-media/", "community-posts/",
      "tour-operator-logos/", "training-assets/", "training-thumbnails/", "training-videos/", "org-branding/",
    ]);
  });

  it("accepts keys under those prefixes, including the upscaler's source copies", () => {
    for (const key of ["quote-images/1-a.jpg", "booking-images/1-a.png", "hub-images/x.webp", "social-upscale/r.png", "social-upscale/source/s.jpg", "image-upscale/r.png", "image-upscale/source/s.jpg", "tour-operator-logos/1-a.png", "training-assets/1-a.jpg", "training-thumbnails/1-a.jpg", "training-videos/1-a.mp4", "org-branding/o1/logo/1-a.png"]) {
      expect(isPublicImageKey(key), key).toBe(true);
    }
  });

  it("refuses private prefixes, traversal and junk", () => {
    for (const key of ["client-files/1.pdf", "note-attachments/1.pdf", "ticket-attachments/1.pdf", "hr/doc.pdf", "invoices/1.pdf", "training/v.mp4", "training-videos/", "tour-operator-logos/../hr/doc.pdf", "/quote-images/1.jpg", "quote-images/../client-files/1.pdf", "quote-images/", "", "quote-images\\1.jpg"]) {
      expect(isPublicImageKey(key), key).toBe(false);
    }
    expect(isPublicImageKey(undefined)).toBe(false);
    expect(isPublicImageKey(["quote-images/1.jpg"])).toBe(false);
  });
});

describe("s3KeyFromStoredUrl", () => {
  it("returns the key for any proxy url, so logo and training cleanup find their own objects", () => {
    for (const key of ["quote-images/1-a.jpg", "tour-operator-logos/1-a.png", "training-videos/1-a.mp4", "training-assets/1.jpg"]) {
      expect(s3KeyFromStoredUrl(buildImageProxyUrl(key)), key).toBe(key);
    }
  });

  it("returns null for other urls, traversal and malformed encodings", () => {
    expect(s3KeyFromStoredUrl("https://x.test/a.jpg")).toBeNull();
    expect(s3KeyFromStoredUrl("/api/v2/files/img?key=%E0%A4%A")).toBeNull();
    expect(s3KeyFromStoredUrl(buildImageProxyUrl("quote-images/../hr/doc.pdf"))).toBeNull();
  });
});

describe("dealImageKeyFromStoredUrl / deleteImageByStoredUrl", () => {
  it("only yields deal image keys, never private files, logos or training media", () => {
    expect(dealImageKeyFromStoredUrl(buildImageProxyUrl("quote-images/1-a.jpg"))).toBe("quote-images/1-a.jpg");
    for (const key of ["client-files/1.pdf", "hr/doc.pdf", "note-attachments/1.pdf", "tour-operator-logos/1.png", "training-videos/1.mp4"]) {
      expect(dealImageKeyFromStoredUrl(buildImageProxyUrl(key)), key).toBeNull();
    }
  });

  it("deletes a deal image by default, refuses a logo unless its own prefix is passed", async () => {
    send.mockReset();
    await deleteImageByStoredUrl(buildImageProxyUrl("quote-images/1-a.jpg"));
    expect(send).toHaveBeenCalledTimes(1);
    send.mockClear();
    await deleteImageByStoredUrl(buildImageProxyUrl("tour-operator-logos/1.png"));
    await deleteImageByStoredUrl(buildImageProxyUrl("client-files/1.pdf"), ["tour-operator-logos/"]);
    expect(send).not.toHaveBeenCalled();
    await deleteImageByStoredUrl(buildImageProxyUrl("tour-operator-logos/1.png"), ["tour-operator-logos/"]);
    expect(send).toHaveBeenCalledTimes(1);
  });
});

describe("isAcceptableImageUrl / normalizeAcceptableImageUrls", () => {
  it("accepts inline images, the app's uploads and avatars, own proxy urls and http(s) links", () => {
    for (const url of ["data:image/png;base64,AAAA", "/uploads/a.jpg", "/avatars/a.jpg", buildImageProxyUrl("hub-images/a.jpg"), "https://cdn.test/a.jpg", "http://cdn.test/a.jpg"]) {
      expect(isAcceptableImageUrl(url), url).toBe(true);
    }
  });

  it("refuses scripts, files, private proxy keys and non-strings", () => {
    for (const url of ["javascript:alert(1)", "file:///etc/passwd", "ftp://x/a.jpg", buildImageProxyUrl("client-files/1.pdf"), "not a url", ""]) {
      expect(isAcceptableImageUrl(url), url).toBe(false);
    }
    expect(isAcceptableImageUrl(42)).toBe(false);
  });

  it("normalize trims, de-duplicates and 400s on an unacceptable image", () => {
    expect(normalizeAcceptableImageUrls([" https://x.test/a.jpg ", "https://x.test/a.jpg", ""])).toEqual(["https://x.test/a.jpg"]);
    expect(normalizeAcceptableImageUrls(undefined)).toEqual([]);
    expect(() => normalizeAcceptableImageUrls([buildImageProxyUrl("hr/doc.pdf")])).toThrowError(/Images must be/);
  });
});

describe("partitionAcceptableImageUrls", () => {
  it("keeps the good strings in order and reports the rest instead of throwing", () => {
    const privateProxy = buildImageProxyUrl("client-files/1.pdf");
    const result = partitionAcceptableImageUrls([
      " https://cdn.test/a.jpg ", null, "//cdn.test/b.jpg", "www.cdn.test/c.jpg", privateProxy, "javascript:alert(1)",
      "https://cdn.test/a.jpg", "", "   ", 42, buildImageProxyUrl("hub-images/ok.jpg"),
    ]);
    expect(result.accepted).toEqual(["https://cdn.test/a.jpg", buildImageProxyUrl("hub-images/ok.jpg")]);
    expect(result.dropped).toEqual([UNUSABLE_IMAGE_LABEL, "//cdn.test/b.jpg", "www.cdn.test/c.jpg", privateProxy, "javascript:alert(1)", UNUSABLE_IMAGE_LABEL]);
  });

  it("a proxy url for a non-public key is dropped, never accepted", () => {
    const { accepted, dropped } = partitionAcceptableImageUrls([buildImageProxyUrl("hr/doc.pdf"), buildImageProxyUrl("client-files/x.png")]);
    expect(accepted).toEqual([]);
    expect(dropped).toHaveLength(2);
  });

  it("is empty for a non-array", () => {
    expect(partitionAcceptableImageUrls(undefined)).toEqual({ accepted: [], dropped: [] });
  });
});

describe("social-media/ uploads stay out of galleries and the delete helper", () => {
  const social = buildImageProxyUrl("social-media/org1/1-a.jpg");

  it("is servable and public, but not a deal gallery prefix", () => {
    expect(isPublicImageKey("social-media/org1/1-a.jpg")).toBe(true);
    expect(DEAL_IMAGE_KEY_PREFIXES).not.toContain("social-media/");
    expect(dealImageKeyFromStoredUrl(social)).toBeNull();
  });

  it("a quote or booking gallery refuses the url (isAcceptableImageUrl / normalizeAcceptableImageUrls / partition)", () => {
    expect(isAcceptableImageUrl(social)).toBe(false);
    expect(() => normalizeAcceptableImageUrls([social])).toThrow();
    expect(partitionAcceptableImageUrls([social])).toEqual({ accepted: [], dropped: [social] });
  });

  it("the social-post path accepts it, and still refuses private keys", () => {
    expect(isAcceptableSocialImageUrl(social)).toBe(true);
    expect(isAcceptableSocialImageUrl("https://cdn.test/a.jpg")).toBe(true);
    expect(isAcceptableSocialImageUrl(buildImageProxyUrl("client-files/1.pdf"))).toBe(false);
  });

  it("deleteImageByStoredUrl never deletes one with the default allow-list", async () => {
    send.mockReset();
    await deleteImageByStoredUrl(social);
    expect(send).not.toHaveBeenCalled();
  });
});

describe("copyPublicImageToPrefix", () => {
  const head = (over: Record<string, unknown> = {}) => ({ ContentType: "image/jpeg", ContentLength: 1000, ...over });

  it("looks at the object, then copies it to a fresh key under the prefix keeping the extension, leaving the source alone", async () => {
    send.mockReset();
    send.mockResolvedValueOnce(head()).mockResolvedValueOnce({});
    const url = await copyPublicImageToPrefix("quote-images/1-a b.jpg", "community-posts/post1");
    expect(send).toHaveBeenCalledTimes(2);
    expect(send.mock.calls[0][0].input).toEqual({ Bucket: "bucket", Key: "quote-images/1-a b.jpg" });
    const input = send.mock.calls[1][0].input as { Bucket: string; CopySource: string; Key: string };
    expect(input.Bucket).toBe("bucket");
    expect(input.CopySource).toBe("bucket/quote-images/1-a%20b.jpg");
    expect(input.Key).toMatch(/^community-posts\/post1\/\d+-[0-9a-f-]+\.jpg$/);
    expect(s3KeyFromStoredUrl(url)).toBe(input.Key);
  });

  it("copies from deal gallery, social upload and community post prefixes only", async () => {
    for (const key of ["quote-images/a.jpg", "booking-images/a.jpg", "hub-images/a.jpg", "social-upscale/a.jpg", "image-upscale/a.jpg", "social-media/o1/a.jpg", "community-posts/p1/a.jpg"]) {
      send.mockReset();
      send.mockResolvedValueOnce(head()).mockResolvedValueOnce({});
      await expect(copyPublicImageToPrefix(key, "community-posts/p")).resolves.toContain("community-posts");
    }
  });

  it("refuses private, traversing and non-gallery keys (logos, training) without calling S3", async () => {
    send.mockReset();
    for (const key of [
      "client-files/1.pdf", "quote-images/../hr/doc.pdf", "/quote-images/1.jpg",
      "tour-operator-logos/a.png", "training-videos/a.mp4", "training-assets/a.jpg",
    ]) {
      await expect(copyPublicImageToPrefix(key, "community-posts/post1")).rejects.toMatchObject({ statusCode: 400 });
    }
    expect(send).not.toHaveBeenCalled();
  });

  it("refuses an object that is not an allowed image type, is empty, or is over 8 MB, and never copies it", async () => {
    for (const bad of [
      head({ ContentType: "application/pdf" }),
      head({ ContentType: "image/svg+xml" }),
      head({ ContentType: undefined }),
      head({ ContentLength: 0 }),
      head({ ContentLength: 8 * 1024 * 1024 + 1 }),
    ]) {
      send.mockReset();
      send.mockResolvedValueOnce(bad);
      await expect(copyPublicImageToPrefix("quote-images/a.jpg", "community-posts/p")).rejects.toMatchObject({ statusCode: 400 });
      expect(send).toHaveBeenCalledTimes(1);
    }
  });

  it("accepts a content type with parameters and an object of exactly 8 MB", async () => {
    send.mockReset();
    send.mockResolvedValueOnce(head({ ContentType: "Image/PNG; charset=binary", ContentLength: 8 * 1024 * 1024 })).mockResolvedValueOnce({});
    await expect(copyPublicImageToPrefix("quote-images/a.png", "community-posts/p")).resolves.toContain("community-posts");
  });
});
