import { beforeEach, describe, expect, it, vi } from "vitest";
import type { NextFunction, Request, Response } from "express";

const mocks = vi.hoisted(() => ({ apply: vi.fn() }));
vi.mock("./isell-check-override.service", () => ({ isellCheckOverrideService: { apply: mocks.apply } }));
vi.mock("./isell-check.controller", () => ({ isellCheckController: { forBooking: vi.fn(), requestCheck: vi.fn() } }));
vi.mock("../../utils/scope", () => ({ getScope: () => ({ orgId: "o", userId: "u" }) }));

import { blockReadOnlyClientWrites } from "../../middlewares/auth/block-read-only-roles";
import { isellCheckOverrideController } from "./isell-check-override.controller";
import staffRouter from "./isell-check-staff.routes";
import { isellOverrideValidator } from "./isell-check.validator";

const BOOKING = "11111111-1111-4111-8111-111111111111";
const CHECK = "22222222-2222-4222-8222-222222222222";

interface Layer {
  route?: { path: string; methods: Record<string, boolean>; stack: { handle: unknown }[] };
}

beforeEach(() => vi.resetAllMocks());

describe("POST /bookings/:bookingId/isell-checks/override", () => {
  it("is a POST that refuses read-only roles before anything else", () => {
    const route = (staffRouter.stack as unknown as Layer[]).find((l) => l.route?.path === "/override")?.route;
    expect(route?.methods.post).toBe(true);
    expect(route?.stack).toHaveLength(3);
    expect(route?.stack[0].handle).toBe(blockReadOnlyClientWrites);
    expect(route?.stack[2].handle).toBe(isellCheckOverrideController.apply);
  });

  it("accepts only a check id: figures can never come from the request", () => {
    const ok = { params: { bookingId: BOOKING }, body: { checkId: CHECK } };
    expect(isellOverrideValidator.safeParse(ok).success).toBe(true);
    expect(isellOverrideValidator.safeParse({ ...ok, body: {} }).success).toBe(false);
    expect(isellOverrideValidator.safeParse({ ...ok, body: { checkId: "x" } }).success).toBe(false);
    expect(isellOverrideValidator.safeParse({ ...ok, body: { checkId: CHECK, salesPrice: 1 } }).success).toBe(false);
  });

  it("passes the scope, booking and check to the service and answers uncached with the refreshed view", async () => {
    mocks.apply.mockResolvedValue({ latest: null, notice: null });
    const res = { setHeader: vi.fn(), status: vi.fn().mockReturnThis(), json: vi.fn().mockReturnThis() };
    const next = vi.fn();
    await isellCheckOverrideController.apply({ params: { bookingId: BOOKING }, body: { checkId: CHECK } } as unknown as Request, res as unknown as Response, next as NextFunction);
    expect(mocks.apply).toHaveBeenCalledWith({ orgId: "o", userId: "u" }, BOOKING, CHECK);
    expect(res.setHeader).toHaveBeenCalledWith("Cache-Control", "no-store");
    expect(res.json).toHaveBeenCalledWith(expect.objectContaining({ data: { latest: null, notice: null } }));
    expect(next).not.toHaveBeenCalled();
  });
});
