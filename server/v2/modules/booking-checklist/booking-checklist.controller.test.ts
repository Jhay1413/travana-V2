import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("./booking-checklist.service", () => ({
  bookingChecklistService: { listForClient: vi.fn(), setPassengers: vi.fn(), applyStep: vi.fn() },
}));

import { bookingChecklistController } from "./booking-checklist.controller";
import { bookingChecklistService } from "./booking-checklist.service";

function req(over: { params?: Record<string, unknown>; body?: unknown } = {}) {
  return {
    params: over.params ?? {}, body: over.body ?? {}, query: {}, orgId: "o1", branchId: "b1", orgRole: "agent", orgRoles: ["agent"],
    user: { authType: "password", userId: "viewer" },
  } as never;
}
function mockRes() {
  const res: Record<string, ReturnType<typeof vi.fn>> = {};
  res.status = vi.fn().mockReturnValue(res);
  res.json = vi.fn().mockReturnValue(res);
  return res;
}
const scopeMatcher = expect.objectContaining({ orgId: "o1", orgRole: "agent", userId: "viewer" });

beforeEach(() => vi.clearAllMocks());

describe("bookingChecklistController", () => {
  it("listForClient passes the client id and the caller's scope and wraps the answer in the envelope", async () => {
    const data = { bookings: [] };
    vi.mocked(bookingChecklistService.listForClient).mockResolvedValue(data);
    const res = mockRes();
    await bookingChecklistController.listForClient(req({ params: { clientId: "c1" } }), res as never, vi.fn());
    expect(bookingChecklistService.listForClient).toHaveBeenCalledWith("c1", scopeMatcher);
    expect(res.status).toHaveBeenCalledWith(200);
    expect(res.json).toHaveBeenCalledWith({ success: true, message: expect.any(String), data });
  });

  it("setPassengers passes the booking id and body", async () => {
    vi.mocked(bookingChecklistService.setPassengers).mockResolvedValue({ booking: {}, notices: [] } as never);
    await bookingChecklistController.setPassengers(req({ params: { bookingId: "b1" }, body: { passengerIds: null } }), mockRes() as never, vi.fn());
    expect(bookingChecklistService.setPassengers).toHaveBeenCalledWith("b1", { passengerIds: null }, scopeMatcher);
  });

  it("applyStep passes the booking id and action and returns the card with its notices", async () => {
    const data = { booking: { bookingId: "b1" }, notices: ["Lanzarote: checked in."] };
    vi.mocked(bookingChecklistService.applyStep).mockResolvedValue(data as never);
    const res = mockRes();
    await bookingChecklistController.applyStep(req({ params: { bookingId: "b1" }, body: { action: "markCheckedIn" } }), res as never, vi.fn());
    expect(bookingChecklistService.applyStep).toHaveBeenCalledWith("b1", { action: "markCheckedIn" }, scopeMatcher);
    expect(res.json).toHaveBeenCalledWith({ success: true, message: expect.any(String), data });
  });

  it("an error from the service goes to next() (the global error middleware), not into the response", async () => {
    const err = new Error("boom");
    vi.mocked(bookingChecklistService.applyStep).mockRejectedValue(err);
    const next = vi.fn();
    bookingChecklistController.applyStep(req({ params: { bookingId: "b1" }, body: { action: "complete" } }), mockRes() as never, next);
    await new Promise((resolve) => setImmediate(resolve));
    expect(next).toHaveBeenCalledWith(err);
  });
});
