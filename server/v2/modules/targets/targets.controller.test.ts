import { describe, it, expect, vi, beforeEach } from "vitest";
import type { Request, Response } from "express";

vi.mock("./targets.service", () => ({
  getTargetsGrid: vi.fn(),
  saveGridRow: vi.fn(),
  getTargetsHistory: vi.fn(),
}));
vi.mock("../../utils/scope", () => ({ getScope: vi.fn(() => ({ orgId: "o1", orgRole: "org_admin" })) }));
vi.mock("../../utils/request-actor", () => ({ getRequestActor: vi.fn(() => ({ userId: "actor1" })) }));

import * as controller from "./targets.controller";
import * as service from "./targets.service";

function call(handler: unknown, req: Partial<Request>) {
  const res = { status: vi.fn().mockReturnThis(), json: vi.fn().mockReturnThis() };
  const next = vi.fn();
  (handler as (rq: Request, rs: Response, n: () => void) => unknown)(req as Request, res as unknown as Response, next);
  return { res, next };
}

const flush = () => new Promise((r) => setImmediate(r));

beforeEach(() => vi.clearAllMocks());

describe("targets grid controller", () => {
  it("GET /grid passes the year and wraps the grid in the success envelope", async () => {
    const grid = { year: 2026, currentYear: 2026, currentMonth: 10, monthElapsedShare: 0.5, rows: [] };
    vi.mocked(service.getTargetsGrid).mockResolvedValue(grid);
    const { res } = call(controller.getGrid, { query: { year: "2026" } });
    await flush();
    expect(service.getTargetsGrid).toHaveBeenCalledWith(expect.anything(), 2026);
    expect(res.status).toHaveBeenCalledWith(200);
    expect(res.json).toHaveBeenCalledWith({ success: true, message: "Success", data: grid });
  });

  it("PUT /grid/row hands the body to the service and returns the row", async () => {
    const body = { year: 2026, metric: "profit", kind: "shop", branchId: "b", months: [], stretchPercent: 1 };
    const row = { key: "shop:b:" };
    vi.mocked(service.saveGridRow).mockResolvedValue(row as never);
    const { res } = call(controller.saveGridRow, { body });
    await flush();
    expect(service.saveGridRow).toHaveBeenCalledWith(expect.anything(), { userId: "actor1" }, body);
    expect(res.json).toHaveBeenCalledWith(expect.objectContaining({ success: true, data: row }));
  });

  it("GET /history defaults the limit to 6 and honours an explicit one", async () => {
    vi.mocked(service.getTargetsHistory).mockResolvedValue({ items: [] });
    call(controller.getHistory, { query: {} });
    await flush();
    expect(service.getTargetsHistory).toHaveBeenLastCalledWith(expect.anything(), 6);
    const { res } = call(controller.getHistory, { query: { limit: "20" } });
    await flush();
    expect(service.getTargetsHistory).toHaveBeenLastCalledWith(expect.anything(), 20);
    expect(res.json).toHaveBeenCalledWith(expect.objectContaining({ data: { items: [] } }));
  });
});
