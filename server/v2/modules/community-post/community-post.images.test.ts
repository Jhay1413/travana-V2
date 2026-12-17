import { describe, it, expect, vi } from "vitest";
import { copyCommunityImagesToQuote, removeCopiedQuoteImages } from "./community-post.images";

const proxy = (key: string) => `/api/v2/files/img?key=${encodeURIComponent(key)}`;

describe("copyCommunityImagesToQuote", () => {
  it("copies each community photo into quote-images/ in order", async () => {
    const copy = vi.fn(async (key: string) => proxy(`quote-images/${key.split("/").pop()}`));
    const result = await copyCommunityImagesToQuote(
      [
        { url: proxy("community-posts/p1/a.jpg"), sourceUrl: "https://x/a.jpg" },
        { url: proxy("community-posts/p1/b.jpg"), sourceUrl: "https://x/b.jpg" },
      ],
      { copy },
    );
    expect(copy).toHaveBeenNthCalledWith(1, "community-posts/p1/a.jpg", "quote-images");
    expect(copy).toHaveBeenNthCalledWith(2, "community-posts/p1/b.jpg", "quote-images");
    expect(result).toEqual({ urls: [proxy("quote-images/a.jpg"), proxy("quote-images/b.jpg")], skipped: 0 });
  });

  it("skips (never fails on) a photo that is not one of ours, is a private key, or whose copy fails", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const copy = vi.fn(async (key: string) => {
      if (key.endsWith("bad.jpg")) throw new Error("s3 down");
      return proxy("quote-images/ok.jpg");
    });
    const result = await copyCommunityImagesToQuote(
      [
        { url: "https://external/a.jpg", sourceUrl: "https://external/a.jpg" },
        { url: proxy("client-files/secret.pdf"), sourceUrl: "x" },
        { url: proxy("community-posts/p1/bad.jpg"), sourceUrl: "x" },
        { url: proxy("community-posts/p1/good.jpg"), sourceUrl: "x" },
      ],
      { copy },
    );
    expect(result).toEqual({ urls: [proxy("quote-images/ok.jpg")], skipped: 3 });
    expect(copy).toHaveBeenCalledTimes(2);
  });

  it("returns nothing for a post with no photos", async () => {
    expect(await copyCommunityImagesToQuote([], { copy: vi.fn() })).toEqual({ urls: [], skipped: 0 });
  });
});

describe("removeCopiedQuoteImages", () => {
  it("deletes every copy and never throws when one delete fails", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const remove = vi.fn(async (url: string) => {
      if (url === "b") throw new Error("nope");
    });
    await expect(removeCopiedQuoteImages(["a", "b", "c"], { remove })).resolves.toBeUndefined();
    expect(remove).toHaveBeenCalledTimes(3);
  });
});
