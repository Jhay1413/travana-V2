import { describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const { guards } = vi.hoisted(() => ({ guards: { isAuthenticated: () => undefined, requirePlatformAdmin: () => undefined } }));
vi.mock("../../middlewares/auth", () => guards);
vi.mock("./isell-platform.controller", () => ({
  isellPlatformController: { listTokens: vi.fn(), createToken: vi.fn(), revokeToken: vi.fn(), getRoutine: vi.fn(), saveRoutine: vi.fn(), testRoutine: vi.fn() },
}));

import router, { platformRoutineTestLimiter } from "./isell-platform.routes";
import { noResponseLog } from "../../middlewares/no-response-log";

interface Layer {
  handle: unknown;
  route?: { path: string; methods: Record<string, boolean>; stack: { handle: unknown }[] };
}
const layers = router.stack as unknown as Layer[];

describe("platform Grok Bot routes (Super Admin)", () => {
  it("declares, before any route: the auth guard, the Super Admin guard and the log guard", () => {
    const first = layers.findIndex((l) => l.route);
    expect(layers.slice(0, first).map((l) => l.handle)).toEqual([guards.isAuthenticated, guards.requirePlatformAdmin, noResponseLog]);
  });

  it("exposes exactly the token and routine endpoints", () => {
    const routes = layers.filter((l) => l.route).map((l) => `${Object.keys(l.route!.methods)[0].toUpperCase()} ${l.route!.path}`).sort();
    expect(routes).toEqual(["DELETE /tokens/:id", "GET /routine", "GET /tokens", "POST /routine/test", "POST /tokens", "PUT /routine"]);
  });

  it("the routine test is rate limited", () => {
    const test = layers.find((l) => l.route?.path === "/routine/test");
    expect(test?.route?.stack[0].handle).toBe(platformRoutineTestLimiter);
  });

  it("is mounted under the platform-admin router, and the per-agency iSell routes sit behind requirePlatformAdmin", () => {
    const source = readFileSync(join(__dirname, "../platform-admin/platform-admin.routes.ts"), "utf8");
    expect(source).toContain("router.use(   '/isell-platform', isellPlatformRoutes)");
    for (const line of source.split("\n").filter((l) => l.includes("/isell") && l.includes("router.") && !l.includes("isell-platform"))) {
      expect(line, line).toContain("requirePlatformAdmin");
    }
    const router2 = source.indexOf("router.use(requirePlatformAdmin)");
    expect(router2).toBeGreaterThan(-1);
    expect(router2).toBeLessThan(source.indexOf("'/isell-platform'"));
  });
});
