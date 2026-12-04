import { describe, it, expect, vi, beforeEach } from "vitest";

const mocks = vi.hoisted(() => ({ preformatImages: vi.fn() }));
vi.mock("./image-upscale.service", () => ({ imageUpscaleService: { preformatImages: mocks.preformatImages } }));

import { imageUpscaleController } from "./image-upscale.controller";

const QUOTE_ID = "11111111-1111-4111-8111-111111111111";

function mockRes() {
  const res: { status: ReturnType<typeof vi.fn>; json: ReturnType<typeof vi.fn> } = { status: vi.fn(), json: vi.fn() };
  res.status.mockReturnValue(res);
  res.json.mockReturnValue(res);
  return res;
}

beforeEach(() => vi.clearAllMocks());

describe("imageUpscaleController.preformatImages", () => {
  it("passes quote id, urls and the caller scope to the service and returns its summary", async () => {
    const summary = { queued: [], alreadyDone: ["/a"], alreadyActive: [], ignored: [], capReached: [] };
    mocks.preformatImages.mockResolvedValue(summary);
    const req = {
      body: { quoteId: QUOTE_ID, imageUrls: ["/a"] },
      orgId: "o1",
      branchId: "br1",
      orgRole: "agent",
      orgRoles: ["agent"],
      user: { authType: "password", userId: "u1" },
    } as never;
    const res = mockRes();
    const next = vi.fn();
    await imageUpscaleController.preformatImages(req, res as never, next);
    await new Promise((resolve) => setImmediate(resolve));

    expect(next).not.toHaveBeenCalled();
    expect(mocks.preformatImages).toHaveBeenCalledWith(QUOTE_ID, ["/a"], expect.objectContaining({ orgId: "o1" }));
    expect(res.status).toHaveBeenCalledWith(200);
    expect(res.json.mock.calls[0][0]).toMatchObject({ success: true, data: summary });
  });

  it("forwards a service error to next instead of answering", async () => {
    mocks.preformatImages.mockRejectedValue(new Error("boom"));
    const next = vi.fn();
    await imageUpscaleController.preformatImages(
      { body: { quoteId: QUOTE_ID, imageUrls: ["/a"] } } as never,
      mockRes() as never,
      next,
    );
    await new Promise((resolve) => setImmediate(resolve));
    expect(next).toHaveBeenCalled();
  });
});
