import { beforeEach, describe, expect, it, vi } from "vitest";
import { STAFF_PRESIGN_URL } from "@/api/endpoints";

const post = vi.fn();
vi.mock("@/api/client/axios-client", () => ({ default: { post: (...a: unknown[]) => post(...a) } }));
vi.mock("axios", () => ({ default: { put: vi.fn().mockResolvedValue({}) } }));

const { uploadImagesDirect } = await import("./upload-images-direct");

const file = () => new File(["abc"], "a.jpg", { type: "image/jpeg" });

beforeEach(() => {
  post.mockReset();
  post.mockResolvedValue({ data: [{ uploadUrl: "https://s3.test/u", key: "k", proxyUrl: "/p" }] });
});

describe("uploadImagesDirect presign body", () => {
  it("does not send size to the staff endpoint (unchanged)", async () => {
    await uploadImagesDirect([file()]);
    expect(post).toHaveBeenCalledWith(STAFF_PRESIGN_URL, { files: [{ filename: "a.jpg", contentType: "image/jpeg" }] });
  });

  it("sends size when asked (the deal finder endpoint)", async () => {
    await uploadImagesDirect([file()], "/api/v2/deal-finder/images/presign", { includeSize: true });
    expect(post).toHaveBeenCalledWith("/api/v2/deal-finder/images/presign", { files: [{ filename: "a.jpg", contentType: "image/jpeg", size: 3 }] });
  });
});
