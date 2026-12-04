import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("./social-post.service", () => ({
  socialPostService: {
    createGeneralPost: vi.fn(),
    listGeneralPosts: vi.fn(),
    getGeneralPostStatusCounts: vi.fn(),
    deleteGeneralPost: vi.fn(),
  },
}));
vi.mock("./social-post-upload.service", () => ({ socialPostUploadService: { presignUploads: vi.fn() } }));

import { socialPostController } from "./social-post.controller";
import { socialPostService } from "./social-post.service";
import { socialPostUploadService } from "./social-post-upload.service";

function req(over: Record<string, unknown>) {
  return {
    params: {}, body: {}, query: {},
    orgId: "o1", branchId: "br1", orgRole: "agent", orgRoles: ["agent"],
    user: { authType: "password", userId: "u1" },
    ...over,
  } as never;
}
function mockRes() {
  const res: any = {};
  res.status = vi.fn().mockReturnValue(res);
  res.json = vi.fn().mockReturnValue(res);
  return res;
}
const next = vi.fn();
const scopeMatch = expect.objectContaining({ orgId: "o1", branchId: "br1", userId: "u1" });

beforeEach(() => vi.clearAllMocks());

describe("general post controller", () => {
  it("POST create answers 201 with the new post and passes the scope", async () => {
    vi.mocked(socialPostService.createGeneralPost).mockResolvedValue({ id: "g1" } as never);
    const res = mockRes();
    await socialPostController.createGeneralPost(req({ body: { title: "T" } }), res, next);
    expect(socialPostService.createGeneralPost).toHaveBeenCalledWith(scopeMatch, { title: "T" });
    expect(res.status).toHaveBeenCalledWith(201);
    expect(res.json).toHaveBeenCalledWith({ success: true, message: expect.any(String), data: { id: "g1" } });
  });

  it("GET list parses the query into typed filters", async () => {
    const page = { items: [], page: 1, limit: 10, total: 0, hasMore: false };
    vi.mocked(socialPostService.listGeneralPosts).mockResolvedValue(page);
    const res = mockRes();
    await socialPostController.listGeneralPosts(req({ query: { page: "1", limit: "10", status: "draft" } }), res, next);
    expect(socialPostService.listGeneralPosts).toHaveBeenCalledWith({ page: 1, limit: 10, status: "draft" }, scopeMatch);
    expect(res.json).toHaveBeenCalledWith({ success: true, message: expect.any(String), data: page });
  });

  it("GET status-counts passes search and the range", async () => {
    vi.mocked(socialPostService.getGeneralPostStatusCounts).mockResolvedValue({ total: 0, draft: 0, scheduled: 0, posted: 0 });
    const res = mockRes();
    await socialPostController.getGeneralPostStatusCounts(req({ query: { search: "x", from: "2027-01-01T00:00:00Z" } }), res, next);
    expect(socialPostService.getGeneralPostStatusCounts).toHaveBeenCalledWith({ search: "x", from: "2027-01-01T00:00:00Z" }, scopeMatch);
  });

  it("POST presign returns the upload targets", async () => {
    const out = [{ uploadUrl: "https://s3/put", key: "social-media/o1/a.jpg", proxyUrl: "/p" }];
    vi.mocked(socialPostUploadService.presignUploads).mockResolvedValue(out);
    const files = [{ filename: "a.jpg", contentType: "image/jpeg", size: 5 }];
    const res = mockRes();
    await socialPostController.presignGeneralPostImages(req({ body: { files } }), res, next);
    expect(socialPostUploadService.presignUploads).toHaveBeenCalledWith(files, scopeMatch);
    expect(res.json).toHaveBeenCalledWith({ success: true, message: expect.any(String), data: out });
  });

  it("DELETE removes the post and answers 200 with the scope passed", async () => {
    vi.mocked(socialPostService.deleteGeneralPost).mockResolvedValue(undefined);
    const res = mockRes();
    await socialPostController.deleteGeneralPost(req({ params: { id: "g1" } }), res, next);
    expect(socialPostService.deleteGeneralPost).toHaveBeenCalledWith("g1", scopeMatch);
    expect(res.json).toHaveBeenCalledWith({ success: true, message: expect.any(String), data: null });
  });
});
