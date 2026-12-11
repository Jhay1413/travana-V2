import { describe, it, expect, vi, beforeEach } from "vitest";
import { EMPTY_TRIP_FILTERS } from "@shared/trip-explorer/trip-explorer.contract";

vi.mock("./trip-explorer.service", () => ({
  tripExplorerService: {
    getItems: vi.fn(), getSummary: vi.fn(), getBoard: vi.fn(), getCalendar: vi.fn(), getOptions: vi.fn(), exportCsv: vi.fn(),
    listViews: vi.fn(), createView: vi.fn(), deleteView: vi.fn(), reassign: vi.fn(),
  },
}));

import { tripExplorerController as c } from "./trip-explorer.controller";
import { tripExplorerService as s } from "./trip-explorer.service";
import { AppError } from "../../utils/error-handler";

function req(over: Record<string, unknown> = {}) {
  return { query: {}, params: {}, body: {}, orgId: "o1", branchId: "b1", orgRole: "org_admin", orgRoles: ["org_admin"], user: { authType: "password", userId: "u1" }, ...over } as never;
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
beforeEach(() => vi.resetAllMocks());

describe("tripExplorerController", () => {
  it("items: reads the query string into typed values and returns the envelope", async () => {
    vi.mocked(s.getItems).mockResolvedValue({ items: [], total: 0, page: 2, pageSize: 30 });
    const res = mockRes();
    await c.getItems(req({ query: { kind: "quote", statuses: "quote:quoted,quote:lost", sort: "price", dir: "desc", groupBy: "agent", page: "2", pageSize: "30", destinations: ["A, B", "C"] } }), res as never, vi.fn());
    expect(res.status).toHaveBeenCalledWith(200);
    expect(res.json.mock.calls[0]![0]).toMatchObject({ success: true, data: { total: 0, page: 2 } });
    expect(s.getItems).toHaveBeenCalledWith(
      expect.objectContaining({ orgId: "o1", orgRole: "org_admin", userId: "u1" }),
      expect.objectContaining({
        filters: expect.objectContaining({ kind: "quote", statuses: ["quote:quoted", "quote:lost"], destinations: ["A, B", "C"] }),
        sort: "price", dir: "desc", groupBy: "agent", page: 2, pageSize: 30,
      }),
    );
  });

  it("summary, board and calendar take the same filters", async () => {
    vi.mocked(s.getSummary).mockResolvedValue({} as never);
    vi.mocked(s.getBoard).mockResolvedValue({ columns: [] });
    vi.mocked(s.getCalendar).mockResolvedValue({ months: [] });
    await c.getSummary(req({ query: { kind: "booking", groupBy: "month" } }), mockRes() as never, vi.fn());
    expect(s.getSummary).toHaveBeenCalledWith(expect.anything(), { filters: { ...EMPTY_TRIP_FILTERS, kind: "booking" }, groupBy: "month" });
    await c.getBoard(req({ query: { agentIds: "u1,u2" } }), mockRes() as never, vi.fn());
    expect(s.getBoard).toHaveBeenCalledWith(expect.anything(), { ...EMPTY_TRIP_FILTERS, agentIds: ["u1", "u2"] });
    await c.getCalendar(req({ query: { travel: "nextYear" } }), mockRes() as never, vi.fn());
    expect(s.getCalendar).toHaveBeenCalledWith(expect.anything(), { ...EMPTY_TRIP_FILTERS, travel: "nextYear" });
  });

  it("options returns the envelope", async () => {
    vi.mocked(s.getOptions).mockResolvedValue({ agents: [], destinations: [], canReassign: false });
    const res = mockRes();
    await c.getOptions(req(), res as never, vi.fn());
    expect(res.json.mock.calls[0]![0]).toMatchObject({ success: true, data: { canReassign: false } });
  });

  it("export sends a CSV attachment with no-store, and passes columns and ids", async () => {
    vi.mocked(s.exportCsv).mockResolvedValue({ csv: "a", filename: "trip-explorer-2026-12-11.csv", rows: 1, truncated: false });
    const res = mockRes();
    await c.exportCsv(req({ query: { columns: "price,client", ids: "quote:3f6b2a40-0b1c-4c52-9a53-7a1e5a1d2c11" } }), res as never, vi.fn());
    expect(res.setHeader).toHaveBeenCalledWith("Content-Type", "text/csv; charset=utf-8");
    expect(res.setHeader).toHaveBeenCalledWith("Cache-Control", "no-store");
    expect(res.setHeader).toHaveBeenCalledWith("Content-Disposition", 'attachment; filename="trip-explorer-2026-12-11.csv"');
    expect(res.setHeader).toHaveBeenCalledWith("x-trip-rows", "1");
    expect(res.setHeader).toHaveBeenCalledWith("x-trip-truncated", "0");
    expect(res.status).toHaveBeenCalledWith(200);
    expect(res.send).toHaveBeenCalledWith("a");
    expect(s.exportCsv).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ columns: ["client", "price"], ids: ["quote:3f6b2a40-0b1c-4c52-9a53-7a1e5a1d2c11"] }));
  });

  it("POST export reads the options from the body, and flags a truncated file", async () => {
    vi.mocked(s.exportCsv).mockResolvedValue({ csv: "b", filename: "f.csv", rows: 5000, truncated: true });
    const res = mockRes();
    const id = "quote:3f6b2a40-0b1c-4c52-9a53-7a1e5a1d2c11";
    await c.exportCsvPost(req({ body: { filters: { kind: "quote" }, sort: "price", dir: "desc", columns: ["price", "client"], ids: [id, id] } }), res as never, vi.fn());
    expect(s.exportCsv).toHaveBeenCalledWith(expect.anything(), {
      filters: { ...EMPTY_TRIP_FILTERS, kind: "quote" }, sort: "price", dir: "desc", columns: ["client", "price"], ids: [id],
    });
    expect(res.setHeader).toHaveBeenCalledWith("x-trip-rows", "5000");
    expect(res.setHeader).toHaveBeenCalledWith("x-trip-truncated", "1");
    expect(res.send).toHaveBeenCalledWith("b");
  });

  it("creating a view answers 201 and passes the validated filters", async () => {
    vi.mocked(s.createView).mockResolvedValue({ id: "v1", name: "My view 1", filters: EMPTY_TRIP_FILTERS, createdAt: "2026-12-11T00:00:00.000Z" });
    const res = mockRes();
    await c.createView(req({ body: { name: "My view 1", filters: { kind: "quote" } } }), res as never, vi.fn());
    expect(res.status).toHaveBeenCalledWith(201);
    expect(s.createView).toHaveBeenCalledWith(expect.anything(), { name: "My view 1", filters: { ...EMPTY_TRIP_FILTERS, kind: "quote" } });
  });

  it("deleting a view answers 204 with no body", async () => {
    vi.mocked(s.deleteView).mockResolvedValue(undefined);
    const res = mockRes();
    await c.deleteView(req({ params: { id: "v1" } }), res as never, vi.fn());
    expect(s.deleteView).toHaveBeenCalledWith(expect.anything(), "v1");
    expect(res.status).toHaveBeenCalledWith(204);
    expect(res.send).toHaveBeenCalledWith();
  });

  it("listing views and reassigning return the envelope", async () => {
    vi.mocked(s.listViews).mockResolvedValue([]);
    vi.mocked(s.reassign).mockResolvedValue({ moved: 1, failed: [{ transactionId: "t2", reason: "Transaction not found" }] });
    const list = mockRes();
    await c.listViews(req(), list as never, vi.fn());
    expect(list.json.mock.calls[0]![0]).toMatchObject({ success: true, data: [] });
    const res = mockRes();
    await c.reassign(req({ body: { transactionIds: ["t1", "t2"], agentId: "a1" } }), res as never, vi.fn());
    expect(s.reassign).toHaveBeenCalledWith(expect.anything(), { transactionIds: ["t1", "t2"], agentId: "a1" });
    expect(res.json.mock.calls[0]![0]).toMatchObject({ success: true, data: { moved: 1, failed: [{ transactionId: "t2" }] } });
  });

  it("forwards a service error (409 limit, 403) to next", async () => {
    vi.mocked(s.createView).mockRejectedValue(new AppError("limit", 409, true, "trip_views_limit"));
    const next = vi.fn();
    c.createView(req({ body: { name: "x", filters: {} } }), mockRes() as never, next);
    await flush();
    expect(next).toHaveBeenCalledWith(expect.objectContaining({ statusCode: 409, code: "trip_views_limit" }));
  });
});
