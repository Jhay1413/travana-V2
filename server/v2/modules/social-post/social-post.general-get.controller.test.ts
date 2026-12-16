import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("./social-post.service", () => ({ socialPostService: { getGeneralPost: vi.fn() } }));
vi.mock("./social-post-upload.service", () => ({ socialPostUploadService: {} }));
import { socialPostController } from "./social-post.controller";
import { socialPostService } from "./social-post.service";
import { generalPostIdSchema } from "./social-post.validator";

const req = (id: string) => ({ params: { id }, body: {}, query: {}, orgId: "o1", branchId: "br1", orgRole: "agent", orgRoles: ["agent"], user: { authType: "password", userId: "u1" } }) as never;
function mockRes() {
  const res: Record<string, ReturnType<typeof vi.fn>> = {};
  res.status = vi.fn().mockReturnValue(res);
  res.json = vi.fn().mockReturnValue(res);
  return res;
}
beforeEach(() => vi.clearAllMocks());

describe("GET /social-posts/general/:id", () => {
  it("returns the single item in the envelope, scoped to the caller", async () => {
    const item = { id: "g1", isGeneralPost: true, status: "draft", communitySourceWarning: "changed" };
    vi.mocked(socialPostService.getGeneralPost).mockResolvedValue(item as never);
    const res = mockRes();
    await socialPostController.getGeneralPost(req("g1"), res as never, vi.fn());
    expect(socialPostService.getGeneralPost).toHaveBeenCalledWith("g1", expect.objectContaining({ orgId: "o1", branchId: "br1" }));
    expect(res.json).toHaveBeenCalledWith({ success: true, message: expect.any(String), data: item });
  });
  it("forwards a 404 to the error middleware", async () => {
    const err = new Error("Travel deal not found");
    vi.mocked(socialPostService.getGeneralPost).mockRejectedValue(err);
    const next = vi.fn();
    await socialPostController.getGeneralPost(req("g1"), mockRes() as never, next);
    await new Promise((r) => setTimeout(r, 0));
    expect(next).toHaveBeenCalledWith(err);
  });
  it("requires a uuid id", () => {
    expect(generalPostIdSchema.safeParse({ params: { id: "nope" } }).success).toBe(false);
    expect(generalPostIdSchema.safeParse({ params: { id: "3f2b8c0e-5a4d-4c1e-9a53-0f6a9d1b7e21" } }).success).toBe(true);
  });
});
