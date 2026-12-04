import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ presign: vi.fn(), put: vi.fn() }));
vi.mock("./social-post.api", () => ({ socialPostApi: { presignGeneralImages: mocks.presign } }));
vi.mock("axios", () => ({ default: { put: mocks.put } }));

import { GENERAL_IMAGE_MAX_BYTES, uploadGeneralImages, validateGeneralImages } from "./upload-general-images";

const file = (name: string, type = "image/jpeg", size = 10) => new File([new Uint8Array(size)], name, { type });
const target = (n: number) => ({ uploadUrl: `https://s3.test/put-${n}`, key: `social-media/o/${n}.jpg`, proxyUrl: `/api/v2/files/img?key=${n}` });

beforeEach(() => {
  vi.clearAllMocks();
  mocks.put.mockResolvedValue({});
});

describe("validateGeneralImages", () => {
  it("refuses non-images, empty files and files over 20 MB", () => {
    const big = file("big.jpg");
    Object.defineProperty(big, "size", { value: GENERAL_IMAGE_MAX_BYTES + 1 });
    const { valid, rejected } = validateGeneralImages([file("a.jpg"), file("v.mp4", "video/mp4"), file("e.png", "image/png", 0), big]);
    expect(valid.map((f) => f.name)).toEqual(["a.jpg"]);
    expect(rejected.map((r) => r.file.name)).toEqual(["v.mp4", "e.png", "big.jpg"]);
  });
});

describe("uploadGeneralImages", () => {
  it("presigns, PUTs the bytes with the declared type and returns the proxy urls in order", async () => {
    const a = file("a.jpg");
    const b = file("b.png", "image/png");
    mocks.presign.mockResolvedValue([target(1), target(2)]);
    const progress: number[] = [];
    const result = await uploadGeneralImages([a, b], (p) => progress.push(p.done));
    expect(mocks.presign).toHaveBeenCalledWith([
      { filename: "a.jpg", contentType: "image/jpeg", size: 10 },
      { filename: "b.png", contentType: "image/png", size: 10 },
    ]);
    expect(mocks.put).toHaveBeenCalledWith("https://s3.test/put-1", a, { headers: { "Content-Type": "image/jpeg" } });
    expect(mocks.put).toHaveBeenCalledWith("https://s3.test/put-2", b, { headers: { "Content-Type": "image/png" } });
    expect(result.uploaded).toEqual([{ file: a, url: target(1).proxyUrl }, { file: b, url: target(2).proxyUrl }]);
    expect(result.failed).toEqual([]);
    expect(progress[progress.length - 1]).toBe(2);
  });

  it("a failed PUT lands only that file in failed", async () => {
    const a = file("a.jpg");
    const b = file("b.jpg");
    mocks.presign.mockResolvedValue([target(1), target(2)]);
    mocks.put.mockResolvedValueOnce({}).mockRejectedValueOnce(new Error("boom"));
    const result = await uploadGeneralImages([a, b]);
    expect(result.uploaded.map((u) => u.file)).toEqual([a]);
    expect(result.failed.map((f) => f.file)).toEqual([b]);
  });

  it("a failed presign fails every file with the server message and never PUTs", async () => {
    mocks.presign.mockRejectedValue(new Error("You do not have permission"));
    const result = await uploadGeneralImages([file("a.jpg"), file("b.jpg")]);
    expect(result.uploaded).toEqual([]);
    expect(result.failed.map((f) => f.reason)).toEqual(["You do not have permission", "You do not have permission"]);
    expect(mocks.put).not.toHaveBeenCalled();
  });

  it("does not presign refused files and reports them as failed", async () => {
    const result = await uploadGeneralImages([file("v.mp4", "video/mp4")]);
    expect(mocks.presign).not.toHaveBeenCalled();
    expect(result.failed).toHaveLength(1);
  });

  it("splits more than 10 files into batches of 10", async () => {
    const files = Array.from({ length: 12 }, (_, i) => file(`f${i}.jpg`));
    mocks.presign.mockImplementation(async (list: unknown[]) => list.map((_, i) => target(i)));
    const result = await uploadGeneralImages(files);
    expect(mocks.presign).toHaveBeenCalledTimes(2);
    expect(mocks.presign.mock.calls[0][0]).toHaveLength(10);
    expect(mocks.presign.mock.calls[1][0]).toHaveLength(2);
    expect(result.uploaded).toHaveLength(12);
  });
});
