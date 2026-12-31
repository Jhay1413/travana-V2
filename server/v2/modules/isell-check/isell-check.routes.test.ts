import { describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { NextFunction, Request, Response } from "express";

vi.mock("./isell-check.controller", () => ({
  isellCheckController: { submit: vi.fn(), batch: vi.fn(), readBack: vi.fn(), pending: vi.fn(), forBooking: vi.fn(), requestCheck: vi.fn() },
}));

vi.mock("./isell-mcp.controller", () => ({
  isellMcpController: { handle: vi.fn(), notAllowed: vi.fn() },
}));

vi.mock("./isell-check-override.controller", () => ({
  isellCheckOverrideController: { apply: vi.fn() },
}));

import router, { ISELL_MAX_BODY_BYTES, isellIpLimiter, isellPlatformTokenLimiter, isellTokenLimiter, limitIsellBody } from "./isell-check.routes";
import staffRouter from "./isell-check-staff.routes";
import { noResponseLog } from "../../middlewares/no-response-log";

interface Layer {
  name: string;
  handle: unknown;
  route?: { path: string; methods: Record<string, boolean> };
}
const layers = router.stack as unknown as Layer[];

function limiterRun(limiter: (req: Request, res: Response, next: NextFunction) => unknown, req: Partial<Request>, times: number) {
  const next = vi.fn();
  const res = { setHeader: vi.fn(), status: vi.fn().mockReturnThis(), json: vi.fn().mockReturnThis() };
  for (let i = 0; i < times; i++) limiter(req as Request, res as unknown as Response, next);
  return { next, res };
}

describe("public iSell router", () => {
  it("applies, in order: per-IP limiter, token guard, per-token limiter, body cap, then the routes", () => {
    const middleware = layers.filter((l) => !l.route).map((l) => l.handle);
    // noResponseLog first: replies (every route, MCP included) are kept out of the request log.
    expect(middleware[0]).toBe(noResponseLog);
    expect(middleware[1]).toBe(isellIpLimiter);
    expect(typeof middleware[2]).toBe("function");
    expect(middleware[2]).not.toBe(isellIpLimiter);
    expect(middleware[3]).toBe(isellTokenLimiter);
    expect(middleware[4]).toBe(isellPlatformTokenLimiter);
    expect(middleware[5]).toBe(limitIsellBody);
    const firstRoute = layers.findIndex((l) => l.route);
    expect(layers.slice(0, firstRoute)).toHaveLength(6);
  });

  it("the platform token has its own limit (300 a minute) and is not counted in the agency limiter, and the reverse", () => {
    const platform = { integrationToken: { id: "ptok", orgId: null, kind: "isell_platform" } } as unknown as Partial<Request>;
    const agencyLimiterOnPlatform = limiterRun(isellTokenLimiter, platform, 100);
    expect(agencyLimiterOnPlatform.next).toHaveBeenCalledTimes(100);
    const first = limiterRun(isellPlatformTokenLimiter, platform, 301);
    expect(first.next).toHaveBeenCalledTimes(300);
    expect(first.res.status).toHaveBeenCalledWith(429);
    const agency = limiterRun(isellPlatformTokenLimiter, { integrationToken: { id: "tok-A", orgId: "o", kind: "isell_check" } } as unknown as Partial<Request>, 100);
    expect(agency.next).toHaveBeenCalledTimes(100);
  });

  it("the staff panel route also keeps its reply out of the request log", () => {
    expect((staffRouter.stack as unknown as Layer[]).filter((l) => !l.route).map((l) => l.handle)).toContain(noResponseLog);
  });

  it("exposes exactly the four REST endpoints plus the MCP connector (POST; GET and DELETE answer 405)", () => {
    const routes = layers.filter((l) => l.route).map((l) => `${Object.keys(l.route!.methods)[0].toUpperCase()} ${l.route!.path}`).sort();
    expect(routes).toEqual(["DELETE /mcp", "GET /checks/:ref", "GET /mcp", "GET /pending-checks", "POST /checks", "POST /checks/batch", "POST /mcp"]);
  });

  it("the per-IP limiter answers 429 with Retry-After after 120 requests from one address", () => {
    const { res, next } = limiterRun(isellIpLimiter, { ip: "203.0.113.9" }, 121);
    expect(next).toHaveBeenCalledTimes(120);
    expect(res.status).toHaveBeenCalledWith(429);
    expect(res.setHeader).toHaveBeenCalledWith("Retry-After", expect.any(String));
  });

  it("the per-token limiter is keyed by token, so another token is unaffected, and it skips unauthenticated requests", () => {
    const first = limiterRun(isellTokenLimiter, { integrationToken: { id: "tok-A", orgId: "o" } }, 61);
    expect(first.res.status).toHaveBeenCalledWith(429);
    const other = limiterRun(isellTokenLimiter, { integrationToken: { id: "tok-B", orgId: "o" } }, 1);
    expect(other.next).toHaveBeenCalledOnce();
    const none = limiterRun(isellTokenLimiter, {}, 100);
    expect(none.next).toHaveBeenCalledTimes(100);
  });

  it("the body cap refuses more than 2 MB and lets a normal delivery through", () => {
    const big = limiterRun(limitIsellBody, { rawBody: Buffer.alloc(ISELL_MAX_BODY_BYTES + 1) } as Partial<Request>, 1);
    expect(big.res.status).toHaveBeenCalledWith(413);
    expect(big.next).not.toHaveBeenCalled();
    const ok = limiterRun(limitIsellBody, { rawBody: Buffer.alloc(1000) } as Partial<Request>, 1);
    expect(ok.next).toHaveBeenCalledOnce();
  });
});

describe("mounting in the v2 router (source order check)", () => {
  const source = readFileSync(join(__dirname, "../../routes/index.ts"), "utf8");
  const at = (needle: string): number => {
    const i = source.indexOf(needle);
    expect(i, needle).toBeGreaterThan(-1);
    return i;
  };

  it("/isell is public: mounted beside the other public ingest, with no auth chain, before the first staff mount", () => {
    const line = source.split("\n").find((l) => l.includes("router.use('/isell'")) ?? "";
    expect(line).not.toContain("...auth");
    expect(at("router.use('/isell'")).toBeLessThan(at("router.use('/users'"));
    expect(at("router.use('/isell'")).toBeGreaterThan(at("router.use('/ingest/community-posts'"));
  });

  it("the booking panel and token routes sit behind the staff auth chain, and the panel is declared before /bookings", () => {
    const panel = source.split("\n").find((l) => l.includes("/bookings/:bookingId/isell-checks")) ?? "";
    const tokens = source.split("\n").find((l) => l.includes("router.use('/integration-tokens'")) ?? "";
    expect(panel).toContain("...auth");
    expect(tokens).toContain("...auth");
    expect(at("router.use('/bookings/:bookingId/isell-checks'")).toBeLessThan(at("router.use('/bookings',"));
  });
});

describe("staff iSell router", () => {
  it("is one GET plus the request and override POSTs", () => {
    const routes = (staffRouter.stack as unknown as Layer[]).filter((l) => l.route).map((l) => `${Object.keys(l.route!.methods).join(",").toUpperCase()} ${l.route!.path}`);
    expect(routes.sort()).toEqual(["GET /", "POST /override", "POST /request"]);
  });
});
