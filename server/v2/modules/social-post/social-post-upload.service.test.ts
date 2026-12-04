import { describe, it, expect, vi, beforeEach } from "vitest";

const mocks = vi.hoisted(() => ({ presignPut: vi.fn() }));

vi.mock("../../utils/image-storage", async () => {
  const actual = await vi.importActual<typeof import("../../utils/image-storage")>("../../utils/image-storage");
  return { ...actual, getPresignedPutUrl: mocks.presignPut };
});
vi.mock("./social-post.service", () => ({
  assertCanCreateGeneralPost: (scope: { orgId: string | null }) => {
    if (!scope.orgId) throw Object.assign(new Error("An agency is required to create a general post"), { statusCode: 403 });
    return scope;
  },
}));

import { socialPostUploadService } from "./social-post-upload.service";
import type { Scope } from "../../utils/scope";

const scope: Scope = { orgId: "org1", branchId: "b1", orgRole: "agent", orgRoles: ["agent"], userId: "u1", branchType: "shop", ownsHomeworkerBranch: false };
const jpg = { filename: "holiday.jpg", contentType: "image/jpeg", size: 1234 };

beforeEach(() => {
  vi.clearAllMocks();
  mocks.presignPut.mockImplementation(async (key: string) => `https://s3.test/put/${key}`);
});

describe("socialPostUploadService.presignUploads", () => {
  it("builds keys under social-media/<orgId>/ from the caller's scope and returns the durable proxy url", async () => {
    const [out] = await socialPostUploadService.presignUploads([jpg], scope);
    expect(out.key).toMatch(/^social-media\/org1\/\d+-[0-9a-f-]{36}\.jpg$/);
    expect(out.proxyUrl).toBe(`/api/v2/files/img?key=${encodeURIComponent(out.key)}`);
    expect(out.uploadUrl).toBe(`https://s3.test/put/${out.key}`);
    expect(mocks.presignPut).toHaveBeenCalledWith(out.key, "image/jpeg", 1234);
  });

  it("takes the extension from the mime type, never from the client's file name", async () => {
    const [out] = await socialPostUploadService.presignUploads([{ filename: "evil.html", contentType: "image/png", size: 10 }], scope);
    expect(out.key.endsWith(".png")).toBe(true);
    expect(out.key).not.toContain("evil");
  });

  it("gives every file its own unguessable key", async () => {
    const out = await socialPostUploadService.presignUploads([jpg, jpg], scope);
    expect(new Set(out.map((o) => o.key)).size).toBe(2);
  });

  it.each([["video/mp4"], ["image/svg+xml"], ["application/pdf"], ["text/html"]])("rejects %s with 400", async (contentType) => {
    await expect(socialPostUploadService.presignUploads([{ ...jpg, contentType }], scope)).rejects.toMatchObject({ statusCode: 400 });
    expect(mocks.presignPut).not.toHaveBeenCalled();
  });

  it("rejects an oversized or empty declared size and a bad file count", async () => {
    await expect(socialPostUploadService.presignUploads([{ ...jpg, size: 21 * 1024 * 1024 }], scope)).rejects.toMatchObject({ statusCode: 400 });
    await expect(socialPostUploadService.presignUploads([{ ...jpg, size: 0 }], scope)).rejects.toMatchObject({ statusCode: 400 });
    await expect(socialPostUploadService.presignUploads([], scope)).rejects.toMatchObject({ statusCode: 400 });
    await expect(socialPostUploadService.presignUploads(Array.from({ length: 11 }, () => jpg), scope)).rejects.toMatchObject({ statusCode: 400 });
  });

  it("is refused with no agency in scope", async () => {
    await expect(socialPostUploadService.presignUploads([jpg], { orgId: null })).rejects.toMatchObject({ statusCode: 403 });
    expect(mocks.presignPut).not.toHaveBeenCalled();
  });
});

describe("stored uploads are usable at schedule time", () => {
  it("social-media/ keys are public image keys, so resolveUploadableUrl can sign them", async () => {
    const { isPublicImageKey, publicImageKeyFromStoredUrl, buildImageProxyUrl } = await vi.importActual<typeof import("../../utils/image-storage")>("../../utils/image-storage");
    const key = "social-media/org1/1-a.jpg";
    expect(isPublicImageKey(key)).toBe(true);
    expect(publicImageKeyFromStoredUrl(buildImageProxyUrl(key))).toBe(key);
  });
});
