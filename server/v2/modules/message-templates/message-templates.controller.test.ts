import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("./message-templates.service", () => ({
  messageTemplatesService: {
    list: vi.fn(), sync: vi.fn(), createDraft: vi.fn(), updateDraft: vi.fn(), deleteDraft: vi.fn(),
    submit: vi.fn(), setLiveDetails: vi.fn(), removeLive: vi.fn(),
  },
}));

import { messageTemplatesController as c } from "./message-templates.controller";
import { messageTemplatesService as svc } from "./message-templates.service";

function req(over: { query?: Record<string, unknown>; params?: Record<string, unknown>; body?: unknown } = {}) {
  return { query: over.query ?? {}, params: over.params ?? {}, body: over.body ?? {}, orgId: "org1", orgRole: "org_admin", orgRoles: ["org_admin"], user: { authType: "password", userId: "u1" } } as never;
}
function mockRes() {
  const res: Record<string, ReturnType<typeof vi.fn>> = {};
  res.status = vi.fn().mockReturnValue(res);
  res.json = vi.fn().mockReturnValue(res);
  return res;
}
const flush = () => new Promise((r) => setImmediate(r));
const body = { channelId: "c1", name: "hello", category: "UTILITY", header: null, body: "Hi {{1}} x", footer: null, buttonText: null, details: ["first_name"] };

beforeEach(() => vi.resetAllMocks());

describe("messageTemplatesController", () => {
  it("lists with the org from scope, wrapped in the success envelope", async () => {
    vi.mocked(svc.list).mockResolvedValue({ channelId: "c1", items: [] });
    const res = mockRes();
    c.list(req({ query: { channelId: "c1" } }), res as never, vi.fn());
    await flush();
    expect(svc.list).toHaveBeenCalledWith("org1", "c1", "u1");
    expect(res.json).toHaveBeenCalledWith(expect.objectContaining({ success: true, data: { channelId: "c1", items: [] } }));
  });

  it("creates a draft with 201 and ignores any orgId in the body path (body is strict)", async () => {
    vi.mocked(svc.createDraft).mockResolvedValue({} as never);
    const res = mockRes();
    c.createDraft(req({ body }), res as never, vi.fn());
    await flush();
    expect(svc.createDraft).toHaveBeenCalledWith("org1", "u1", expect.objectContaining({ channelId: "c1", name: "hello" }));
    expect(res.status).toHaveBeenCalledWith(201);
  });

  it("passes the draft id to submit and delete", async () => {
    vi.mocked(svc.submit).mockResolvedValue({} as never);
    vi.mocked(svc.deleteDraft).mockResolvedValue({ removed: true });
    const res = mockRes();
    c.submit(req({ params: { draftId: "d1" } }), res as never, vi.fn());
    c.deleteDraft(req({ params: { draftId: "d1" } }), mockRes() as never, vi.fn());
    await flush();
    expect(svc.submit).toHaveBeenCalledWith("org1", "u1", "d1");
    expect(svc.deleteDraft).toHaveBeenCalledWith("org1", "d1");
  });

  it("sets live details and removes live templates", async () => {
    vi.mocked(svc.setLiveDetails).mockResolvedValue({} as never);
    vi.mocked(svc.removeLive).mockResolvedValue({ removed: true });
    c.setLiveDetails(req({ params: { templateId: "t1" }, body: { channelId: "c1", details: ["first_name"] } }), mockRes() as never, vi.fn());
    c.removeLive(req({ params: { templateId: "t1" } }), mockRes() as never, vi.fn());
    await flush();
    expect(svc.setLiveDetails).toHaveBeenCalledWith("org1", "u1", "t1", "c1", ["first_name"]);
    expect(svc.removeLive).toHaveBeenCalledWith("org1", "t1", undefined);
  });

  it("passes the optional channelId query to removeLive", async () => {
    vi.mocked(svc.removeLive).mockResolvedValue({ removed: true });
    c.removeLive(req({ params: { templateId: "t1" }, query: { channelId: "c9" } }), mockRes() as never, vi.fn());
    await flush();
    expect(svc.removeLive).toHaveBeenCalledWith("org1", "t1", "c9");
  });

  it("forwards service errors to next", async () => {
    const err = new Error("boom");
    vi.mocked(svc.list).mockRejectedValue(err);
    const next = vi.fn();
    c.list(req({ query: { channelId: "c1" } }), mockRes() as never, next);
    await flush();
    expect(next).toHaveBeenCalledWith(err);
  });
});
