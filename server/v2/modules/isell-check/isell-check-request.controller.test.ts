import { beforeEach, describe, expect, it, vi } from "vitest";
import express from "express";
import type { AddressInfo } from "node:net";
import type { Server } from "node:http";
import { AppError } from "../../utils/error-handler";
import { errorHandler } from "../../middlewares/error.middleware";

const mocks = vi.hoisted(() => ({ requestNow: vi.fn(), forBooking: vi.fn() }));
vi.mock("./isell-check-request.service", () => ({ isellCheckRequestService: { requestNow: mocks.requestNow } }));
vi.mock("./isell-check.service", () => ({ isellCheckService: { forBooking: mocks.forBooking } }));

import staffRoutes from "./isell-check-staff.routes";

// The real staff router (log gate, validator, controller) over HTTP, with the services mocked.
let server: Server;
let base = "";
const BOOKING = "7b7c7d5e-1111-4222-8333-444455556666";

beforeEach(async () => {
  vi.resetAllMocks();
  if (server) await new Promise<void>((r) => server.close(() => r()));
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    req.orgId = "org-1";
    req.orgRole = "agent";
    next();
  });
  app.use("/api/v2/bookings/:bookingId/isell-checks", staffRoutes);
  app.use(errorHandler);
  await new Promise<void>((resolve) => { server = app.listen(0, resolve); });
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/v2/bookings`;
});

const post = (id: string) => fetch(`${base}/${id}/isell-checks/request`, { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}" });

describe("POST /bookings/:id/isell-checks/request", () => {
  it("201 with {requestedAt, dispatched, dispatchStatus} in the staff envelope", async () => {
    mocks.requestNow.mockResolvedValue({ requestedAt: "2026-12-18T10:00:00.000Z", dispatched: false, dispatchStatus: "not_configured" });
    const res = await post(BOOKING);
    expect(res.status).toBe(201);
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(((await res.json()) as { data: unknown }).data).toEqual({ requestedAt: "2026-12-18T10:00:00.000Z", dispatched: false, dispatchStatus: "not_configured" });
    expect(mocks.requestNow).toHaveBeenCalledWith(expect.objectContaining({ orgId: "org-1" }), BOOKING);
  });

  it("the 10-minute refusal is a 409 carrying the code and retryAfter", async () => {
    mocks.requestNow.mockRejectedValue(new AppError("A moment ago", 409, true, "ISELL_RECENTLY_REQUESTED", { retryAfter: 300 }));
    const res = await post(BOOKING);
    expect(res.status).toBe(409);
    expect(await res.json()).toMatchObject({ code: "ISELL_RECENTLY_REQUESTED", retryAfter: 300 });
  });

  it("not set up and not checkable are 409s with their codes", async () => {
    mocks.requestNow.mockRejectedValueOnce(new AppError("Set up", 409, true, "ISELL_NOT_SET_UP"));
    expect(await (await post(BOOKING)).json()).toMatchObject({ code: "ISELL_NOT_SET_UP" });
    mocks.requestNow.mockRejectedValueOnce(new AppError("No HAY", 409, true, "ISELL_NOT_CHECKABLE", { reason: "no_hays_ref" }));
    expect(await (await post(BOOKING)).json()).toMatchObject({ code: "ISELL_NOT_CHECKABLE", reason: "no_hays_ref" });
  });

  it("an id that is not a UUID is a 400 and never reaches the service", async () => {
    expect((await post("nope")).status).toBe(400);
    expect(mocks.requestNow).not.toHaveBeenCalled();
  });
});
