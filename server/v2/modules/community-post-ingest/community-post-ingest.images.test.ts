import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("axios", () => ({ default: { get: vi.fn() } }));
vi.mock("../../utils/safe-fetch-url", () => ({
  assertPublicHttpUrl: vi.fn(),
  createPublicOnlyAgents: vi.fn(() => ({ httpAgent: "http-agent", httpsAgent: "https-agent" })),
}));
vi.mock("../../utils/image-storage", () => ({
  ALLOWED_IMAGE_MIME_TYPES: ["image/jpeg", "image/png", "image/webp", "image/gif"],
  COMMUNITY_POST_KEY_PREFIX: "community-posts/",
  uploadBufferToS3: vi.fn(),
  deleteImageByStoredUrl: vi.fn(),
}));
import axios from "axios";
import { assertPublicHttpUrl } from "../../utils/safe-fetch-url";
import { deleteImageByStoredUrl, uploadBufferToS3 } from "../../utils/image-storage";
import {
  COMMUNITY_IMAGE_MAX_BYTES,
  copyCommunityImage,
  copyCommunityImages,
  deleteCommunityImages,
  sniffImageMime,
} from "./community-post-ingest.images";

const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0]);

beforeEach(() => vi.clearAllMocks());

describe("sniffImageMime", () => {
  it("recognises the allowed types by their first bytes", () => {
    expect(sniffImageMime(JPEG)).toBe("image/jpeg");
    expect(sniffImageMime(Buffer.from("GIF89a"))).toBe("image/gif");
    expect(sniffImageMime(Buffer.from("RIFF\0\0\0\0WEBPVP8 "))).toBe("image/webp");
    expect(sniffImageMime(Buffer.from("<svg></svg>"))).toBeNull();
  });
});

describe("copyCommunityImage", () => {
  it("stores a valid image under community-posts/<id>, with redirects off, the size cap, a 5 s timeout and pinned agents", async () => {
    vi.mocked(axios.get).mockResolvedValue({ data: JPEG, headers: { "content-type": "image/jpeg; charset=x" } });
    vi.mocked(uploadBufferToS3).mockResolvedValue("/api/v2/files/img?key=k");
    expect(await copyCommunityImage("p1", "https://x.test/a.jpg")).toBe("/api/v2/files/img?key=k");
    expect(uploadBufferToS3).toHaveBeenCalledWith(expect.any(Buffer), "image/jpeg", "community-posts/p1");
    expect(axios.get).toHaveBeenCalledWith(
      "https://x.test/a.jpg",
      expect.objectContaining({
        maxRedirects: 0,
        maxContentLength: COMMUNITY_IMAGE_MAX_BYTES,
        maxBodyLength: COMMUNITY_IMAGE_MAX_BYTES,
        timeout: 5000,
        httpAgent: "http-agent",
        httpsAgent: "https-agent",
      }),
    );
  });
  it("refuses a private address before any request is made", async () => {
    vi.mocked(assertPublicHttpUrl).mockRejectedValueOnce(new Error("Image URL points to a private address"));
    await expect(copyCommunityImage("p1", "https://10.0.0.1/a.jpg")).rejects.toThrow("private address");
    expect(axios.get).not.toHaveBeenCalled();
  });
  it("refuses a redirect (the request fails instead of following it)", async () => {
    vi.mocked(axios.get).mockRejectedValue(Object.assign(new Error("Request failed with status code 302"), { response: { status: 302 } }));
    await expect(copyCommunityImage("p1", "https://x.test/a.jpg")).rejects.toThrow("302");
    expect(uploadBufferToS3).not.toHaveBeenCalled();
  });
  it("refuses a body over the size cap", async () => {
    vi.mocked(axios.get).mockResolvedValue({ data: Buffer.concat([JPEG, Buffer.alloc(COMMUNITY_IMAGE_MAX_BYTES)]), headers: { "content-type": "image/jpeg" } });
    await expect(copyCommunityImage("p1", "https://x.test/a.jpg")).rejects.toThrow("too large");
    expect(uploadBufferToS3).not.toHaveBeenCalled();
  });
  it("refuses a wrong or spoofed type", async () => {
    vi.mocked(axios.get).mockResolvedValue({ data: Buffer.from("<svg/>"), headers: { "content-type": "image/jpeg" } });
    await expect(copyCommunityImage("p1", "https://x.test/a.jpg")).rejects.toThrow();
    vi.mocked(axios.get).mockResolvedValue({ data: JPEG, headers: { "content-type": "text/html" } });
    await expect(copyCommunityImage("p1", "https://x.test/a.jpg")).rejects.toThrow();
  });
});

describe("copyCommunityImages", () => {
  beforeEach(() => vi.spyOn(console, "warn").mockImplementation(() => undefined));

  it("reuses stored copies, copies new ones and skips failures, keeping the order", async () => {
    const copy = vi.fn(async (_id: string, url: string) => {
      if (url.endsWith("bad.jpg")) throw new Error("nope");
      return `/stored/${url.split("/").pop()}`;
    });
    const out = await copyCommunityImages(
      "p1",
      ["https://x/old.jpg", "https://x/bad.jpg", "https://x/new.jpg"],
      [{ url: "/stored/old-copy", sourceUrl: "https://x/old.jpg" }],
      { copy },
    );
    expect(out).toEqual([{ url: "/stored/old-copy", sourceUrl: "https://x/old.jpg" }, { url: "/stored/new.jpg", sourceUrl: "https://x/new.jpg" }]);
    expect(copy).toHaveBeenCalledTimes(2);
  });

  it("copies 4 at a time", async () => {
    let running = 0;
    let peak = 0;
    const copy = vi.fn(async (_id: string, url: string) => {
      running++;
      peak = Math.max(peak, running);
      await new Promise((r) => setTimeout(r, 10));
      running--;
      return `/s/${url}`;
    });
    const urls = Array.from({ length: 10 }, (_, i) => `https://x/${i}.jpg`);
    const out = await copyCommunityImages("p1", urls, [], { copy });
    expect(peak).toBe(4);
    expect(out.map((i) => i.sourceUrl)).toEqual(urls);
  });

  it("skips the photos not started when the overall budget is used up", async () => {
    let clock = 0;
    const copy = vi.fn(async (_id: string, url: string) => {
      clock += 40_000;
      return `/s/${url}`;
    });
    const out = await copyCommunityImages("p1", ["https://x/1.jpg", "https://x/2.jpg", "https://x/3.jpg"], [], {
      copy,
      concurrency: 1,
      budgetMs: 60_000,
      now: () => clock,
    });
    expect(out.map((i) => i.sourceUrl)).toEqual(["https://x/1.jpg", "https://x/2.jpg"]);
    expect(copy).toHaveBeenCalledTimes(2);
  });
});

describe("deleteCommunityImages", () => {
  it("removes only under the community prefix and never throws", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    vi.mocked(deleteImageByStoredUrl).mockRejectedValueOnce(new Error("s3 down")).mockResolvedValue(undefined);
    await expect(deleteCommunityImages([{ url: "/a", sourceUrl: "x" }, { url: "/b", sourceUrl: "y" }])).resolves.toBeUndefined();
    expect(deleteImageByStoredUrl).toHaveBeenCalledTimes(2);
    expect(deleteImageByStoredUrl).toHaveBeenCalledWith("/a", ["community-posts/"]);
  });
});
