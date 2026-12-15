import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("./activity-log.service", () => ({ activityLogService: { list: vi.fn(), options: vi.fn() } }));

import { activityLogController as c } from "./activity-log.controller";
import { activityLogService as s } from "./activity-log.service";
import { AppError } from "../../utils/error-handler";

function req(over: Record<string, unknown> = {}) {
  return { query: {}, params: {}, body: {}, orgId: "o1", branchId: null, orgRole: "org_admin", orgRoles: ["org_admin"], user: { authType: "password", userId: "u1" }, ...over } as never;
}
function mockRes() {
  const res: Record<string, ReturnType<typeof vi.fn>> = {};
  res.status = vi.fn().mockReturnValue(res);
  res.json = vi.fn().mockReturnValue(res);
  return res;
}
const flush = () => new Promise((r) => setImmediate(r));
beforeEach(() => vi.resetAllMocks());

describe("activityLogController", () => {
  it("list: parses the query into typed values and wraps the page in the envelope", async () => {
    vi.mocked(s.list).mockResolvedValue({ items: [], total: 0, page: 2, pageSize: 50 });
    const res = mockRes();
    await c.list(req({ query: { page: "2", pageSize: "50", category: "Clients", q: "smith", from: "2026-12-01" } }), res as never, vi.fn());
    expect(res.status).toHaveBeenCalledWith(200);
    expect(res.json.mock.calls[0]![0]).toMatchObject({ success: true, data: { total: 0, page: 2, pageSize: 50 } });
    expect(s.list).toHaveBeenCalledWith(
      expect.objectContaining({ orgId: "o1", orgRole: "org_admin", userId: "u1" }),
      expect.objectContaining({ page: 2, pageSize: 50, category: "Clients", q: "smith", from: "2026-12-01" }),
    );
  });
  it("list: defaults to page 1 of 25", async () => {
    vi.mocked(s.list).mockResolvedValue({ items: [], total: 0, page: 1, pageSize: 25 });
    await c.list(req(), mockRes() as never, vi.fn());
    expect(vi.mocked(s.list).mock.calls[0]![1]).toMatchObject({ page: 1, pageSize: 25 });
  });
  it("list: a service refusal reaches the error middleware", async () => {
    vi.mocked(s.list).mockRejectedValue(new AppError("No organisation context", 403));
    const next = vi.fn();
    await c.list(req(), mockRes() as never, next);
    await flush();
    expect(next).toHaveBeenCalledWith(expect.objectContaining({ statusCode: 403 }));
  });
  it("options: passes the agency filter through", async () => {
    vi.mocked(s.options).mockResolvedValue({ actors: [], entityTypes: [] });
    const res = mockRes();
    await c.options(req({ query: { orgId: "x" } }), res as never, vi.fn());
    expect(s.options).toHaveBeenCalledWith(expect.objectContaining({ orgId: "o1" }), "x");
    expect(res.json.mock.calls[0]![0]).toMatchObject({ success: true, data: { actors: [] } });
  });
});
