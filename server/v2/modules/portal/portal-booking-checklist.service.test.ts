import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("../booking-checklist/booking-checklist.service", () => ({ bookingChecklistService: { portalChecklist: vi.fn() } }));

import { bookingChecklistService } from "../booking-checklist/booking-checklist.service";
import { portalBookingChecklistService } from "./portal-booking-checklist.service";
import { portalBookingChecklistController } from "./portal-booking-checklist.controller";
import { AppError } from "../../utils/error-handler";

beforeEach(() => vi.resetAllMocks());

describe("portalBookingChecklistService", () => {
  it("asks the checklist for the SESSION client's booking, never a client named by the request", async () => {
    const data = { bookingId: "b1", steps: [], passengerIds: [] };
    vi.mocked(bookingChecklistService.portalChecklist).mockResolvedValue(data);
    expect(await portalBookingChecklistService.get("session-client", "b1")).toBe(data);
    expect(bookingChecklistService.portalChecklist).toHaveBeenCalledWith("session-client", "b1");
  });

  it("someone else's booking is a 404 from the checklist and stays a 404", async () => {
    vi.mocked(bookingChecklistService.portalChecklist).mockRejectedValue(new AppError("Booking not found", 404));
    await expect(portalBookingChecklistService.get("session-client", "someone-elses")).rejects.toMatchObject({ statusCode: 404 });
  });
});

describe("portalBookingChecklistController", () => {
  it("answers the plain portal JSON for the signed-in client", async () => {
    const data = { bookingId: "b1", steps: [], passengerIds: ["lead"] };
    vi.mocked(bookingChecklistService.portalChecklist).mockResolvedValue(data);
    const res = { json: vi.fn() };
    const req = { portalClient: { clientId: "session-client" }, params: { id: "b1" }, headers: {}, socket: {} };
    const next = vi.fn();
    await (portalBookingChecklistController.get as unknown as (...a: unknown[]) => Promise<void>)(req, res, next);
    expect(bookingChecklistService.portalChecklist).toHaveBeenCalledWith("session-client", "b1");
    expect(res.json).toHaveBeenCalledWith(data);
  });
});
