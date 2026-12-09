import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("./forwards.service", () => ({
  DEFAULT_UPCOMING_DAYS: 14,
  forwardsService: { getOverview: vi.fn(), getUpcoming: vi.fn(), getMonthBookings: vi.fn(), exportCsv: vi.fn() },
}));

import { forwardsController as c } from "./forwards.controller";
import { forwardsService as s } from "./forwards.service";
import { AppError } from "../../utils/error-handler";

function req(over: Record<string, unknown> = {}) {
  return { query: {}, params: {}, body: {}, orgId: "o1", branchId: null, orgRole: "org_admin", orgRoles: ["org_admin"], user: { authType: "password", userId: "u1" }, ...over } as never;
}
function mockRes() {
  const res: Record<string, ReturnType<typeof vi.fn>> = {};
  res.status = vi.fn().mockReturnValue(res);
  res.json = vi.fn().mockReturnValue(res);
  res.send = vi.fn().mockReturnValue(res);
  res.setHeader = vi.fn().mockReturnValue(res);
  return res;
}
const flush = () => new Promise((r) => setImmediate(r));
beforeEach(() => vi.clearAllMocks());

describe("forwardsController", () => {
  it("overview returns 200 in the envelope", async () => {
    vi.mocked(s.getOverview).mockResolvedValue({ months: [] } as never);
    const res = mockRes();
    await c.getOverview(req(), res as never, vi.fn());
    expect(res.status).toHaveBeenCalledWith(200);
    expect(res.json.mock.calls[0][0]).toMatchObject({ success: true, data: { months: [] } });
  });

  it("upcoming defaults days to 14 and converts the query string", async () => {
    vi.mocked(s.getUpcoming).mockResolvedValue({} as never);
    await c.getUpcoming(req(), mockRes() as never, vi.fn());
    expect(s.getUpcoming).toHaveBeenLastCalledWith(expect.objectContaining({ orgId: "o1" }), 14);
    await c.getUpcoming(req({ query: { days: "30" } }), mockRes() as never, vi.fn());
    expect(s.getUpcoming).toHaveBeenLastCalledWith(expect.anything(), 30);
  });

  it("month bookings passes the month param", async () => {
    vi.mocked(s.getMonthBookings).mockResolvedValue({} as never);
    await c.getMonthBookings(req({ params: { month: "2026-12" } }), mockRes() as never, vi.fn());
    expect(s.getMonthBookings).toHaveBeenCalledWith(expect.anything(), "2026-12");
  });

  it("forwards a 403/400 service error to next", async () => {
    vi.mocked(s.getOverview).mockRejectedValue(new AppError("Select an organisation first", 403, true, "NO_ORGANISATION"));
    const next = vi.fn();
    c.getOverview(req(), mockRes() as never, next);
    await flush();
    expect(next).toHaveBeenCalledWith(expect.objectContaining({ statusCode: 403, code: "NO_ORGANISATION" }));
  });

  it("export sends a CSV attachment with no-store", async () => {
    vi.mocked(s.exportCsv).mockResolvedValue({ csv: "a", filename: "forwards-2026-12-08.csv" });
    const res = mockRes();
    await c.exportCsv(req(), res as never, vi.fn());
    expect(res.setHeader).toHaveBeenCalledWith("Content-Type", "text/csv; charset=utf-8");
    expect(res.setHeader).toHaveBeenCalledWith("Cache-Control", "no-store");
    expect(res.setHeader).toHaveBeenCalledWith("Content-Disposition", 'attachment; filename="forwards-2026-12-08.csv"');
    expect(res.status).toHaveBeenCalledWith(200);
    expect(res.send).toHaveBeenCalledWith("a");
  });
});
