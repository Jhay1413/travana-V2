import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("./community-post.service", () => ({
  communityPostService: { list: vi.fn(), getById: vi.fn(), addToSocial: vi.fn(), adminList: vi.fn(), adminSetStatus: vi.fn() },
}));
vi.mock("./community-post.details.service", () => ({ communityPostDetailsService: { getDetails: vi.fn() } }));
import { communityPostDetailsService } from "./community-post.details.service";
import { communityPostController } from "./community-post.controller";
import { communityPostService as service } from "./community-post.service";

const req = (over: Record<string, unknown>) => ({
  params: {}, body: {}, query: {}, orgId: "o1", branchId: "b1", orgRole: "agent", orgRoles: ["agent"], user: { authType: "password", userId: "u1" }, ...over,
}) as never;
function mockRes() {
  const res: Record<string, ReturnType<typeof vi.fn>> = {};
  res.status = vi.fn().mockReturnValue(res);
  res.json = vi.fn().mockReturnValue(res);
  return res;
}
const next = vi.fn();
const scopeMatch = expect.objectContaining({ orgId: "o1", branchId: "b1", userId: "u1" });

beforeEach(() => vi.clearAllMocks());

describe("community post controller", () => {
  it("GET / parses the query (defaults) and wraps the page in the envelope", async () => {
    const page = { items: [], total: 0, page: 1, pageSize: 24 };
    vi.mocked(service.list).mockResolvedValue(page);
    const res = mockRes();
    await communityPostController.list(req({ query: { search: " sun ", added: "not_added", page: "2", pageSize: "10" } }), res as never, next);
    expect(service.list).toHaveBeenCalledWith(
      { page: 2, pageSize: 10, when: "all", sort: "new", regions: [], dests: [], price: [], board: [], who: [], from: [], q: "sun", destination: undefined, added: "not_added" },
      scopeMatch,
    );
    expect(res.json).toHaveBeenCalledWith({ success: true, message: expect.any(String), data: page });
    await communityPostController.list(req({}), mockRes() as never, next);
    expect(service.list).toHaveBeenLastCalledWith(
      { page: 1, pageSize: 24, when: "all", sort: "new", regions: [], dests: [], price: [], board: [], who: [], from: [], q: undefined, destination: undefined, added: "all" },
      scopeMatch,
    );
  });
  it("GET /:id returns the item", async () => {
    vi.mocked(service.getById).mockResolvedValue({ id: "c1" } as never);
    const res = mockRes();
    await communityPostController.getById(req({ params: { id: "c1" } }), res as never, next);
    expect(service.getById).toHaveBeenCalledWith("c1", scopeMatch);
    expect(res.json).toHaveBeenCalledWith({ success: true, message: expect.any(String), data: { id: "c1" } });
  });
  it("GET /:id/details returns the popup details in the envelope", async () => {
    vi.mocked(communityPostDetailsService.getDetails).mockResolvedValue({ id: "c1" } as never);
    const res = mockRes();
    await communityPostController.getDetails(req({ params: { id: "c1" } }), res as never, next);
    expect(communityPostDetailsService.getDetails).toHaveBeenCalledWith("c1");
    expect(res.json).toHaveBeenCalledWith({ success: true, message: expect.any(String), data: { id: "c1" } });
  });
  it("POST /:id/add-to-social answers 200 {postId, alreadyAdded, generationFailed}", async () => {
    const data = { postId: "g1", alreadyAdded: false, generationFailed: false };
    vi.mocked(service.addToSocial).mockResolvedValue(data);
    const res = mockRes();
    await communityPostController.addToSocial(req({ params: { id: "c1" } }), res as never, next);
    expect(service.addToSocial).toHaveBeenCalledWith("c1", scopeMatch);
    expect(res.status).toHaveBeenCalledWith(200);
    expect(res.json).toHaveBeenCalledWith({ success: true, message: expect.any(String), data });
  });
  it("forwards a service error to the error middleware", async () => {
    const err = new Error("403");
    vi.mocked(service.addToSocial).mockRejectedValue(err);
    await communityPostController.addToSocial(req({ params: { id: "c1" } }), mockRes() as never, next);
    await new Promise((r) => setTimeout(r, 0));
    expect(next).toHaveBeenCalledWith(err);
  });
  it("Super Admin list and status change", async () => {
    vi.mocked(service.adminList).mockResolvedValue({ items: [], total: 0, page: 1, pageSize: 24 });
    await communityPostController.adminList(req({ query: { status: "hidden" } }), mockRes() as never, next);
    expect(service.adminList).toHaveBeenCalledWith({ page: 1, pageSize: 24, search: undefined, status: "hidden" });
    vi.mocked(service.adminSetStatus).mockResolvedValue({ id: "c1", status: "hidden" });
    const res = mockRes();
    await communityPostController.adminSetStatus(req({ params: { id: "c1" }, body: { status: "hidden" } }), res as never, next);
    expect(service.adminSetStatus).toHaveBeenCalledWith("c1", "hidden");
    expect(res.json).toHaveBeenCalledWith({ success: true, message: expect.any(String), data: { id: "c1", status: "hidden" } });
  });
});
