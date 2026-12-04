import { describe, it, expect, vi, beforeEach } from "vitest";
import type { NextFunction, Request, RequestHandler, Response } from "express";

vi.mock("./portal.repository", () => ({ portalRepository: { findSessionState: vi.fn() } }));
vi.mock("./portal-login-token.repository", () => ({ portalLoginTokenRepository: {} }));
vi.mock("../neon-client/neon-client.repository", () => ({ neonClientRepository: {} }));
vi.mock("./portal-webauthn.service", () => ({ portalWebauthnService: {} }));
vi.mock("./portal-deals.service", () => ({ portalDealsService: {} }));
vi.mock("./portal-bookings.service", () => ({ portalBookingsService: {} }));
vi.mock("./portal.service", () => ({ portalService: {} }));
vi.mock("./portal-booking-detail.controller", () => ({ portalBookingDetailController: { detail: vi.fn() } }));
vi.mock("./portal.controller", () => {
  const spies: Record<string, ReturnType<typeof vi.fn>> = {};
  return { portalController: new Proxy(spies, { get: (target, key: string) => (target[key] ??= vi.fn()) }) };
});

import portalRouter from "./portal.routes";
import { portalAuth, portalAuthAllowingPinChange } from "./portal.middleware";
import { portalRepository } from "./portal.repository";
import { signPortalToken, PIN_CHANGE_REQUIRED_CODE, type PortalAuthMethod } from "./portal-auth";
import { AppError } from "../../utils/error-handler";

interface Layer {
  route?: { path: string; methods: Record<string, boolean>; stack: Array<{ handle: RequestHandler }> };
  handle?: { stack?: Layer[] };
}

interface FlatRoute {
  key: string;
  handlers: RequestHandler[];
}

/** Every route of the full portal router (nested routers are mounted without a prefix). */
function flatten(stack: Layer[]): FlatRoute[] {
  const out: FlatRoute[] = [];
  for (const layer of stack) {
    if (layer.route) {
      out.push({
        key: `${Object.keys(layer.route.methods)[0].toUpperCase()} ${layer.route.path}`,
        handlers: layer.route.stack.map((s) => s.handle),
      });
    } else if (layer.handle?.stack) {
      out.push(...flatten(layer.handle.stack));
    }
  }
  return out;
}

const all = flatten((portalRouter as unknown as { stack: Layer[] }).stack);
const isGate = (h: RequestHandler) => h === portalAuth || h === portalAuthAllowingPinChange;
const gated = all.filter((r) => r.handlers.some(isGate));

/** Runs just the auth middleware of a route; resolves to the error it passed on (or null when it let the request through). */
async function authOutcome(route: FlatRoute, method: PortalAuthMethod): Promise<AppError | null> {
  const gate = route.handlers.find(isGate) as RequestHandler;
  const req = { headers: { authorization: `Bearer ${signPortalToken({ clientId: "c1", email: "a@b.com", method })}` } } as unknown as Request;
  let result: unknown = undefined;
  const next: NextFunction = (err?: unknown) => { result = err ?? null; };
  await gate(req, {} as Response, next);
  return result as AppError | null;
}

const ALLOWED_WHILE_PIN_UNSET = ["GET /user", "GET /branding", "POST /change-pin"];

describe("must-change-PIN gate on the portal router", () => {
  beforeEach(() => vi.clearAllMocks());

  it("covers a realistic set of authenticated routes (guards the walker itself)", () => {
    for (const key of ["GET /bookings", "GET /bookings/:id", "GET /documents", "POST /webauthn/register/options", "POST /webauthn/register", "GET /quotes", "GET /messages", "POST /message"]) {
      expect(gated.map((r) => r.key), key).toContain(key);
    }
    expect(gated.some((r) => r.key.includes("passport"))).toBe(true);
  });

  it("only the change-PIN screen's own routes are exempt: session read, agency theme, change-PIN", () => {
    const exempt = gated.filter((r) => r.handlers.includes(portalAuthAllowingPinChange)).map((r) => r.key).sort();
    expect(exempt).toEqual([...ALLOWED_WHILE_PIN_UNSET].sort());
  });

  it.each(["default-pin", "pin", "magic-link", "face-id"] as const)("a %s session with must-change set is refused with 403 PIN_CHANGE_REQUIRED on every other route", async (method) => {
    vi.mocked(portalRepository.findSessionState).mockResolvedValue({ mustChangePin: true });
    for (const route of gated.filter((r) => !ALLOWED_WHILE_PIN_UNSET.includes(r.key))) {
      const err = await authOutcome(route, method);
      expect(err, route.key).toBeInstanceOf(AppError);
      expect([err?.statusCode, err?.code], route.key).toEqual([403, PIN_CHANGE_REQUIRED_CODE]);
    }
  });

  it("lets the session read, the theme and change-PIN through while must-change is set", async () => {
    vi.mocked(portalRepository.findSessionState).mockResolvedValue({ mustChangePin: true });
    for (const route of gated.filter((r) => ALLOWED_WHILE_PIN_UNSET.includes(r.key))) {
      expect(await authOutcome(route, "default-pin"), route.key).toBeNull();
    }
  });

  it("is normal on every route once the PIN has been changed (flag cleared on the row)", async () => {
    vi.mocked(portalRepository.findSessionState).mockResolvedValue({ mustChangePin: false });
    for (const route of gated) {
      expect(await authOutcome(route, "pin"), route.key).toBeNull();
    }
  });

  it("a soft-deleted client is 401 even on the exempt routes", async () => {
    vi.mocked(portalRepository.findSessionState).mockResolvedValue(undefined);
    const user = gated.find((r) => r.key === "GET /user") as FlatRoute;
    expect((await authOutcome(user, "pin"))?.statusCode).toBe(401);
  });
});
