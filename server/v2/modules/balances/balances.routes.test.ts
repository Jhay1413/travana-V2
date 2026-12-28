import { describe, expect, it, vi } from "vitest";
import type { NextFunction, Request, Response } from "express";

vi.mock("./balances.controller", () => {
  const h = () => vi.fn();
  return {
    balancesController: {
      summary: h(), list: h(), detail: h(), recordPayment: h(), editPayment: h(), deletePayment: h(),
      moveDueDate: h(), sendReminder: h(), bulkReminders: h(), undoLegacyPaid: h(), bookingPayments: h(), isellCheckAllPreview: h(), isellCheckAll: h(),
    },
  };
});
vi.mock("../conversation-integration/conversation-integration.middleware", () => ({ sendSevenContext: vi.fn() }));

import router from "./balances.routes";

type Handler = (req: Request, res: Response, next: NextFunction) => unknown;
interface Layer {
  handle: Handler;
  route?: { path: string; methods: Record<string, boolean>; stack: Array<{ handle: Handler }> };
}
const layers = router.stack as unknown as Layer[];
const guardIndex = layers.findIndex((l) => !l.route);
const guard = layers[guardIndex]?.handle as Handler;

function run(handler: Handler, orgRole: string) {
  const res = { status: vi.fn().mockReturnThis(), json: vi.fn().mockReturnThis() };
  const next = vi.fn();
  handler({ orgRole } as Request, res as unknown as Response, next);
  return { res, next };
}

describe("balances routes: audience", () => {
  it("the manager guard refuses agents and everyone below a shop manager", () => {
    for (const role of ["agent", "homeworker", "social_media_manager", "referral_agent"]) {
      const { res, next } = run(guard, role);
      expect(res.status).toHaveBeenCalledWith(403);
      expect(next).not.toHaveBeenCalled();
    }
  });

  it("platform admins, org admins and branch managers pass", () => {
    for (const role of ["platform_admin", "org_admin", "branch_manager"]) expect(run(guard, role).next).toHaveBeenCalledOnce();
  });

  it("only the read-only booking payments route sits before the guard (any staff who can read the booking)", () => {
    const before = layers.slice(0, guardIndex).filter((l) => l.route).map((l) => l.route?.path);
    expect(before).toEqual(["/bookings/:bookingId/payments"]);
  });
});

/** Position of the guard among the route entries (routes before it are open to any staff). */
const guardIndexOfRoutes = (): number => layers.slice(0, guardIndex).filter((l) => l.route).length - 1;

describe("balances routes: the contract", () => {
  const routes = layers.filter((l) => l.route).map((l) => `${Object.keys(l.route?.methods ?? {})[0]?.toUpperCase()} ${l.route?.path}`);

  it("exposes exactly the agreed endpoints", () => {
    expect(routes).toEqual([
      "GET /bookings/:bookingId/payments",
      "GET /summary",
      "GET /",
      "GET /isell-check-all",
      "POST /isell-check-all",
      "POST /reminders/bulk",
      "GET /:bookingId",
      "POST /:bookingId/payments",
      "PATCH /:bookingId/payments/:paymentId",
      "DELETE /:bookingId/payments/:paymentId",
      "PUT /:bookingId/due-date",
      "POST /:bookingId/reminders",
      "DELETE /:bookingId/legacy-paid",
    ]);
  });

  it("bulk is declared before /:bookingId so it is never read as an id", () => {
    expect(routes.indexOf("POST /reminders/bulk")).toBeLessThan(routes.indexOf("GET /:bookingId"));
  });

  it("the Check unpaid in iSell routes sit behind the manager guard and before /:bookingId", () => {
    expect(routes.indexOf("GET /isell-check-all")).toBeGreaterThan(guardIndexOfRoutes());
    expect(routes.indexOf("GET /isell-check-all")).toBeLessThan(routes.indexOf("GET /:bookingId"));
    expect(routes.indexOf("POST /isell-check-all")).toBeLessThan(routes.indexOf("GET /:bookingId"));
  });

  it("every route validates before its controller", () => {
    for (const l of layers.filter((x) => x.route)) expect((l.route?.stack.length ?? 0)).toBeGreaterThanOrEqual(2);
  });
});
