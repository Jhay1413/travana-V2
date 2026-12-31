import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Request, Response } from "express";

vi.mock("./balances.service", () => ({
  balancesService: {
    summary: vi.fn(), list: vi.fn(), detail: vi.fn(), recordPayment: vi.fn(), editPayment: vi.fn(), deletePayment: vi.fn(),
    moveDueDate: vi.fn(), sendReminder: vi.fn(), bulkReminders: vi.fn(), undoLegacyPaid: vi.fn(), bookingPayments: vi.fn(),
  },
}));

vi.mock("../isell-check/isell-check-request.service", () => ({ isellCheckRequestService: { requestAllUnpaid: vi.fn() } }));

import { isellCheckRequestService } from "../isell-check/isell-check-request.service";
import { balancesController as c } from "./balances.controller";
import { balancesService } from "./balances.service";

function call(handler: unknown, req: Partial<Request>) {
  const res = { status: vi.fn().mockReturnThis(), json: vi.fn().mockReturnThis(), setHeader: vi.fn() };
  const next = vi.fn();
  (handler as (r: Request, s: Response, n: () => void) => unknown)(
    { orgId: "o1", orgRole: "org_admin", orgRoles: ["org_admin"], branchId: null, user: { authType: "password", userId: "u1" }, query: {}, params: {}, body: {}, ...req } as unknown as Request,
    res as unknown as Response,
    next,
  );
  return { res, next };
}
const flush = () => new Promise((r) => setTimeout(r, 0));

beforeEach(() => vi.clearAllMocks());

describe("balances controller: the HTTP contract", () => {
  it("record payment answers 201 with the detail in the standard envelope", async () => {
    vi.mocked(balancesService.recordPayment).mockResolvedValue({ bookingId: "bk1" } as never);
    const { res } = call(c.recordPayment, { params: { bookingId: "bk1" }, body: { amountPence: 100, method: "card", paidAt: "2026-12-10" } });
    await flush();
    expect(balancesService.recordPayment).toHaveBeenCalledWith(expect.objectContaining({ orgId: "o1" }), "bk1", expect.objectContaining({ amountPence: 100 }));
    expect(res.status).toHaveBeenCalledWith(201);
    expect(res.json).toHaveBeenCalledWith({ success: true, message: "Payment recorded", data: { bookingId: "bk1" } });
  });

  it("the scope always comes from the session, never the body or query", async () => {
    vi.mocked(balancesService.list).mockResolvedValue({ rows: [], total: 0, page: 1, pageSize: 25 });
    call(c.list, { query: { filter: "overdue", orgId: "evil" } as never });
    await flush();
    expect(vi.mocked(balancesService.list).mock.calls[0]?.[0]).toMatchObject({ orgId: "o1" });
  });

  it("hands the due dates of the query to the list and marks the page uncacheable", async () => {
    const data = { rows: [], total: 0, page: 1, pageSize: 25 };
    vi.mocked(balancesService.list).mockResolvedValue(data);
    const query = { filter: "all", dueFrom: "2027-03-01", dueTo: "2027-03-31" };
    const { res } = call(c.list, { query });
    await flush();
    expect(balancesService.list).toHaveBeenCalledWith(expect.anything(), query);
    expect(res.setHeader).toHaveBeenCalledWith("Cache-Control", "no-store");
    expect(res.json).toHaveBeenCalledWith({ success: true, message: "Balances retrieved successfully", data });
  });

  it("delete payment, move due date, undo paid mark and bulk send reach their service calls", async () => {
    for (const fn of [balancesService.deletePayment, balancesService.moveDueDate, balancesService.undoLegacyPaid, balancesService.bulkReminders, balancesService.sendReminder]) {
      vi.mocked(fn as never as () => Promise<unknown>).mockResolvedValue({});
    }
    call(c.deletePayment, { params: { bookingId: "bk1", paymentId: "p1" } });
    call(c.moveDueDate, { params: { bookingId: "bk1" }, body: { dueDate: "2027-01-10", restartReminders: false, tellClient: false } });
    call(c.undoLegacyPaid, { params: { bookingId: "bk1" } });
    call(c.bulkReminders, { body: { expectedCount: 3 } });
    call(c.sendReminder, { params: { bookingId: "bk1" }, body: { stage: 1 } });
    await flush();
    expect(balancesService.deletePayment).toHaveBeenCalledWith(expect.anything(), "bk1", "p1");
    expect(balancesService.moveDueDate).toHaveBeenCalled();
    expect(balancesService.undoLegacyPaid).toHaveBeenCalledWith(expect.anything(), "bk1");
    expect(balancesService.bulkReminders).toHaveBeenCalledWith(expect.anything(), { expectedCount: 3 });
    expect(balancesService.sendReminder).toHaveBeenCalledWith(expect.anything(), "bk1", { stage: 1 });
  });

  it("a service refusal goes to the error middleware (not swallowed)", async () => {
    vi.mocked(balancesService.detail).mockRejectedValue(Object.assign(new Error("Booking not found"), { statusCode: 404 }));
    const { next } = call(c.detail, { params: { bookingId: "bkX" } });
    await flush();
    expect(next).toHaveBeenCalledWith(expect.objectContaining({ statusCode: 404 }));
  });

  it("money responses are never cached", async () => {
    vi.mocked(balancesService.summary).mockResolvedValue({} as never);
    const { res } = call(c.summary, {});
    await flush();
    expect(res.setHeader).toHaveBeenCalledWith("Cache-Control", "no-store");
  });
});

describe("balances controller: Check unpaid in iSell", () => {
  const result = { queued: 2, skipped: { noHaysRef: 0, notLive: 0, checkedToday: 0, recentlyRequested: 0, alreadyWaiting: 0 }, total: 2, estimatedMinutes: 2, leftForLater: 0, maxPerPress: 200, dailyLimit: 500, usedToday: 0, dailyLimitReached: false };

  it("the preview is a 200 that queues nothing (dryRun)", async () => {
    vi.mocked(isellCheckRequestService.requestAllUnpaid).mockResolvedValue(result);
    const { res } = call(c.isellCheckAllPreview, {});
    await flush();
    expect(isellCheckRequestService.requestAllUnpaid).toHaveBeenCalledWith(expect.objectContaining({ orgId: "o1" }), { dryRun: true });
    expect(res.setHeader).toHaveBeenCalledWith("Cache-Control", "no-store");
    expect(res.json).toHaveBeenCalledWith(expect.objectContaining({ success: true, data: result }));
    expect(res.status).not.toHaveBeenCalledWith(201);
  });

  it("the press is a 201 that queues (dryRun false)", async () => {
    vi.mocked(isellCheckRequestService.requestAllUnpaid).mockResolvedValue(result);
    const { res } = call(c.isellCheckAll, {});
    await flush();
    expect(isellCheckRequestService.requestAllUnpaid).toHaveBeenCalledWith(expect.objectContaining({ orgId: "o1" }), { dryRun: false });
    expect(res.status).toHaveBeenCalledWith(201);
    expect(res.json).toHaveBeenCalledWith({ success: true, message: "The checks have been queued", data: result });
  });
});
