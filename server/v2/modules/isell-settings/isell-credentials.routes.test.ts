import { describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { Request, Response } from "express";
import { ISELL_READER_LIMITS } from "@shared/isell-check/isell-reader.contract";
import { isellTestLoginLimiter, testLoginKey } from "./isell-credentials.limiter";

describe("Test login limiter", () => {
  const run = (req: Partial<Request>) => {
    const res = { status: vi.fn().mockReturnThis(), json: vi.fn().mockReturnThis(), setHeader: vi.fn() };
    const next = vi.fn();
    isellTestLoginLimiter({ ip: "9.9.9.9", params: {}, ...req } as Request, res as unknown as Response, next);
    return { res, next };
  };

  it("keys by agency (the :id of a Super Admin, else the caller's own agency), not by IP", () => {
    expect(testLoginKey({ params: { id: "org-a" }, orgId: "org-b" } as unknown as Request)).toBe("org-a");
    expect(testLoginKey({ params: {}, orgId: "org-b" } as unknown as Request)).toBe("org-b");
  });

  it("allows 3 per 15 minutes per agency, then answers 429, and another agency is unaffected", () => {
    expect(ISELL_READER_LIMITS.testLoginMax).toBe(3);
    expect(ISELL_READER_LIMITS.testLoginWindowMinutes).toBe(15);
    for (let i = 0; i < 3; i += 1) expect(run({ orgId: "org-limit" } as Partial<Request>).next).toHaveBeenCalled();
    const blocked = run({ orgId: "org-limit" } as Partial<Request>);
    expect(blocked.next).not.toHaveBeenCalled();
    expect(blocked.res.status).toHaveBeenCalledWith(429);
    expect(run({ orgId: "org-other" } as Partial<Request>).next).toHaveBeenCalled();
    // The Super Admin route for the same agency shares the bucket.
    expect(run({ params: { id: "org-limit" } } as unknown as Partial<Request>).res.status).toHaveBeenCalledWith(429);
  });
});

describe("wiring", () => {
  const read = (rel: string) => readFileSync(join(__dirname, rel), "utf8");

  it("the Super Admin credentials routes are behind requirePlatformAdmin, keep replies out of the log and share the limiter", () => {
    const lines = read("../platform-admin/platform-admin.routes.ts").split("\n").filter((l) => /isell\/(credentials|test-login|confirm-trading-name|reset-trading-name)/.test(l));
    expect(lines).toHaveLength(6);
    for (const l of lines) {
      expect(l).toContain("requirePlatformAdmin");
      expect(l).toContain("noResponseLog");
    }
    expect(lines.find((l) => l.includes("test-login"))).toContain("isellTestLoginLimiter");
  });

  it("the owner routes are org_admin only and keep replies out of the log (see the routes test)", () => {
    const src = read("./isell-settings.routes.ts");
    expect(src).toContain('requireOrgRole(["org_admin"])');
    expect(src).toContain("noResponseLog");
    expect(src).toContain('router.post("/test-login", isellTestLoginLimiter');
  });

  it("request bodies are never logged: the global request logger prints only method, path, status and (unless marked) the reply", () => {
    const src = read("../../middlewares/request-log.ts");
    expect(src).not.toMatch(/req\.body/);
  });
});
