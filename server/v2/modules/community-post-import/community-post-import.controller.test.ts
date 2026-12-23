import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("./community-post-import.service", () => ({ communityPostImportService: { importDeals: vi.fn() } }));
vi.mock("../../utils/request-actor", () => ({ getRequestActor: () => ({ userId: "admin1" }) }));

import { communityPostImportController } from "./community-post-import.controller";
import { communityPostImportService as service } from "./community-post-import.service";

function mockRes() {
  const res: Record<string, ReturnType<typeof vi.fn>> = {};
  res.status = vi.fn().mockReturnValue(res);
  res.json = vi.fn().mockReturnValue(res);
  return res;
}
const next = vi.fn();
const RESULT = { results: [], totals: { received: 0, created: 0, updated: 0, ignored: 0, failed: 0 } };

beforeEach(() => vi.clearAllMocks());

describe("community post import controller", () => {
  it("answers 200 with { success, message, data: { results, totals } }", async () => {
    vi.mocked(service.importDeals).mockResolvedValue(RESULT);
    const res = mockRes();
    await communityPostImportController.import({ body: [{ a: 1 }, { b: 2 }] } as never, res as never, next);
    expect(service.importDeals).toHaveBeenCalledWith([{ a: 1 }, { b: 2 }], "admin1");
    expect(res.status).toHaveBeenCalledWith(200);
    expect(res.json).toHaveBeenCalledWith({ success: true, message: "Community posts imported", data: RESULT });
  });

  it("treats a single object as one deal and unwraps { deals }", async () => {
    vi.mocked(service.importDeals).mockResolvedValue(RESULT);
    await communityPostImportController.import({ body: { hotel: {} } } as never, mockRes() as never, next);
    expect(service.importDeals).toHaveBeenLastCalledWith([{ hotel: {} }], "admin1");
    await communityPostImportController.import({ body: { deals: [{ x: 1 }] } } as never, mockRes() as never, next);
    expect(service.importDeals).toHaveBeenLastCalledWith([{ x: 1 }], "admin1");
  });

  it("passes a service error to the error middleware", async () => {
    const err = new Error("boom");
    vi.mocked(service.importDeals).mockRejectedValue(err);
    await communityPostImportController.import({ body: {} } as never, mockRes() as never, next);
    await new Promise((resolve) => setImmediate(resolve));
    expect(next).toHaveBeenCalledWith(err);
  });
});
