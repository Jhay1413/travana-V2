import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("./community-post-ingest.service", () => ({
  communityPostIngestService: { upsert: vi.fn(), withdraw: vi.fn(), upsertBatch: vi.fn() },
}));

import { communityPostIngestController } from "./community-post-ingest.controller";
import { communityPostIngestService as service } from "./community-post-ingest.service";

function mockRes() {
  const res: Record<string, ReturnType<typeof vi.fn>> = {};
  res.status = vi.fn().mockReturnValue(res);
  res.json = vi.fn().mockReturnValue(res);
  res.end = vi.fn().mockReturnValue(res);
  return res;
}
const req = (over: Record<string, unknown>) => ({ params: {}, body: {}, ...over }) as never;
const next = vi.fn();

beforeEach(() => vi.clearAllMocks());

describe("community post ingest controller", () => {
  it("PUT answers 201 with {id, externalId, status} when created", async () => {
    vi.mocked(service.upsert).mockResolvedValue({ id: "p1", externalId: "e1", status: "active", outcome: "created" });
    const res = mockRes();
    await communityPostIngestController.upsert(req({ params: { externalId: "e1" }, body: { title: " T " } }), res as never, next);
    expect(service.upsert).toHaveBeenCalledWith("e1", expect.objectContaining({ title: "T" }), { title: " T " });
    expect(res.status).toHaveBeenCalledWith(201);
    expect(res.json).toHaveBeenCalledWith({ id: "p1", externalId: "e1", status: "active" });
  });
  it("PUT answers 200 when updated or ignored", async () => {
    vi.mocked(service.upsert).mockResolvedValue({ id: "p1", externalId: "e1", status: "hidden", outcome: "ignored" });
    const res = mockRes();
    await communityPostIngestController.upsert(req({ params: { externalId: "e1" }, body: { title: "T" } }), res as never, next);
    expect(res.status).toHaveBeenCalledWith(200);
    expect(res.json).toHaveBeenCalledWith({ id: "p1", externalId: "e1", status: "hidden" });
  });
  it("DELETE answers 204 with no body", async () => {
    vi.mocked(service.withdraw).mockResolvedValue(undefined);
    const res = mockRes();
    await communityPostIngestController.withdraw(req({ params: { externalId: "e1" } }), res as never, next);
    expect(res.status).toHaveBeenCalledWith(204);
    expect(res.end).toHaveBeenCalled();
  });
  it("DELETE passes a 404 to the error middleware", async () => {
    const err = new Error("nope");
    vi.mocked(service.withdraw).mockRejectedValue(err);
    await communityPostIngestController.withdraw(req({ params: { externalId: "e1" } }), mockRes() as never, next);
    await new Promise((r) => setTimeout(r, 0));
    expect(next).toHaveBeenCalledWith(err);
  });
  it("POST /batch answers 200 {results}", async () => {
    const results = [{ externalId: "a", outcome: "created" as const, id: "p", status: "active" as const }];
    vi.mocked(service.upsertBatch).mockResolvedValue(results);
    const res = mockRes();
    await communityPostIngestController.batch(req({ body: { items: [{ externalId: "a" }] } }), res as never, next);
    expect(res.status).toHaveBeenCalledWith(200);
    expect(res.json).toHaveBeenCalledWith({ results });
  });
});
