import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("./departures.service", () => ({
  departuresService: { list: vi.fn(), summary: vi.fn(), setCheck: vi.fn(), ticketsPage: vi.fn(), balancesPage: vi.fn(), facets: vi.fn() },
}));

import { departuresController } from "./departures.controller";
import { departuresService } from "./departures.service";

function req(over: { query?: Record<string, unknown>; params?: Record<string, unknown>; body?: unknown } = {}) {
  return {
    query: over.query ?? {},
    params: over.params ?? {},
    body: over.body ?? {},
    orgId: "o1",
    branchId: "b1",
    orgRole: "branch_manager",
    orgRoles: ["branch_manager"],
    user: { authType: "password", userId: "viewer" },
  } as never;
}

function mockRes() {
  const res: Record<string, ReturnType<typeof vi.fn>> = {};
  res.status = vi.fn().mockReturnValue(res);
  res.json = vi.fn().mockReturnValue(res);
  return res;
}

const scopeMatcher = expect.objectContaining({ orgId: "o1", branchId: "b1", orgRole: "branch_manager", userId: "viewer" });

beforeEach(() => vi.clearAllMocks());

describe("departuresController", () => {
  it("list forwards the dates and wraps the rows in the success envelope", async () => {
    const data = { rows: [] };
    vi.mocked(departuresService.list).mockResolvedValue(data as never);
    const res = mockRes();
    await departuresController.list(req({ query: { from: "2026-10-20", to: "2026-10-27" } }), res as never, vi.fn());
    expect(departuresService.list).toHaveBeenCalledWith(scopeMatcher, "2026-10-20", "2026-10-27", undefined, undefined, undefined);
    expect(res.status).toHaveBeenCalledWith(200);
    expect(res.json).toHaveBeenCalledWith({ success: true, message: expect.any(String), data });
  });

  it("list passes undefined dates when none are given", async () => {
    vi.mocked(departuresService.list).mockResolvedValue({ rows: [] } as never);
    await departuresController.list(req(), mockRes() as never, vi.fn());
    expect(departuresService.list).toHaveBeenCalledWith(scopeMatcher, undefined, undefined, undefined, undefined, undefined);
  });

  it("list converts limit to a number", async () => {
    vi.mocked(departuresService.list).mockResolvedValue({ rows: [] } as never);
    await departuresController.list(req({ query: { limit: "6" } }), mockRes() as never, vi.fn());
    expect(departuresService.list).toHaveBeenCalledWith(scopeMatcher, undefined, undefined, undefined, undefined, 6);
  });

  it("summary converts days to a number, or leaves it undefined", async () => {
    vi.mocked(departuresService.summary).mockResolvedValue({} as never);
    await departuresController.summary(req({ query: { days: "14" } }), mockRes() as never, vi.fn());
    expect(departuresService.summary).toHaveBeenLastCalledWith(scopeMatcher, 14, undefined, undefined);
    await departuresController.summary(req(), mockRes() as never, vi.fn());
    expect(departuresService.summary).toHaveBeenLastCalledWith(scopeMatcher, undefined, undefined, undefined);
  });

  it("list and summary forward the optional branchId", async () => {
    vi.mocked(departuresService.list).mockResolvedValue({ rows: [] } as never);
    vi.mocked(departuresService.summary).mockResolvedValue({} as never);
    await departuresController.list(req({ query: { branchId: "b2" } }), mockRes() as never, vi.fn());
    expect(departuresService.list).toHaveBeenLastCalledWith(scopeMatcher, undefined, undefined, undefined, "b2", undefined);
    await departuresController.summary(req({ query: { days: "14", branchId: "b2" } }), mockRes() as never, vi.fn());
    expect(departuresService.summary).toHaveBeenLastCalledWith(scopeMatcher, 14, undefined, "b2");
  });

  it("ticketsPage converts page and pageSize to numbers, forwards the filters and wraps the page", async () => {
    const data = { rows: [], total: 0, page: 2, pageSize: 10 };
    vi.mocked(departuresService.ticketsPage).mockResolvedValue(data as never);
    const res = mockRes();
    await departuresController.ticketsPage(
      req({ query: { show: "done", q: "rhodes", operator: "TUI", branchId: "b2", page: "2", pageSize: "10" } }),
      res as never,
      vi.fn(),
    );
    expect(departuresService.ticketsPage).toHaveBeenCalledWith(scopeMatcher, {
      show: "done", q: "rhodes", operator: "TUI", branchId: "b2", page: 2, pageSize: 10,
    });
    expect(res.json).toHaveBeenCalledWith({ success: true, message: expect.any(String), data });
  });

  it("ticketsPage leaves everything undefined when nothing is asked (the service applies the defaults)", async () => {
    vi.mocked(departuresService.ticketsPage).mockResolvedValue({} as never);
    await departuresController.ticketsPage(req(), mockRes() as never, vi.fn());
    expect(departuresService.ticketsPage).toHaveBeenCalledWith(scopeMatcher, {
      show: undefined, q: undefined, operator: undefined, branchId: undefined, page: undefined, pageSize: undefined,
    });
  });

  it("balancesPage forwards show, q, supplier, branch and the converted numbers", async () => {
    vi.mocked(departuresService.balancesPage).mockResolvedValue({} as never);
    await departuresController.balancesPage(
      req({ query: { show: "paid", q: "S1", supplier: "Jet2", page: "3", pageSize: "50" } }),
      mockRes() as never,
      vi.fn(),
    );
    expect(departuresService.balancesPage).toHaveBeenCalledWith(scopeMatcher, {
      show: "paid", q: "S1", supplier: "Jet2", branchId: undefined, page: 3, pageSize: 50,
    });
  });

  it("facets forwards the branch and wraps the answer", async () => {
    const data = { operators: [] };
    vi.mocked(departuresService.facets).mockResolvedValue(data as never);
    const res = mockRes();
    await departuresController.facets(req({ query: { branchId: "b2" } }), res as never, vi.fn());
    expect(departuresService.facets).toHaveBeenCalledWith(scopeMatcher, "b2");
    expect(res.json).toHaveBeenCalledWith({ success: true, message: expect.any(String), data });
  });

  it("setCheck passes the booking id, key and value and returns the row", async () => {
    const row = { bookingId: "bk1" };
    vi.mocked(departuresService.setCheck).mockResolvedValue(row as never);
    const res = mockRes();
    await departuresController.setCheck(
      req({ params: { bookingId: "bk1" }, body: { key: "checkIn", value: true } }),
      res as never,
      vi.fn(),
    );
    expect(departuresService.setCheck).toHaveBeenCalledWith(scopeMatcher, "bk1", "checkIn", true);
    expect(res.json).toHaveBeenCalledWith({ success: true, message: expect.any(String), data: row });
  });

  it("hands service errors to next", async () => {
    const boom = new Error("nope");
    vi.mocked(departuresService.list).mockRejectedValue(boom);
    const next = vi.fn();
    await departuresController.list(req(), mockRes() as never, next);
    await new Promise((r) => setImmediate(r));
    expect(next).toHaveBeenCalledWith(boom);
  });
});
