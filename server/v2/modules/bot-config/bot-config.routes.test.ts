import { describe, it, expect, vi } from "vitest";

const { stub } = vi.hoisted(() => ({ stub: () => new Proxy({}, { get: () => () => undefined }) }));
vi.mock("./bot-config.controller", () => ({ botConfigController: stub() }));

import router from "./bot-config.routes";

interface Layer {
  route?: { path: string; methods: Record<string, boolean>; stack: { handle: (...args: unknown[]) => void }[] };
}
const stack = (router as unknown as { stack: Layer[] }).stack;

function guardFor(path: string, method: string) {
  const layer = stack.find((l) => l.route?.path === path && l.route.methods[method]);
  if (!layer?.route) throw new Error(`no ${method} ${path}`);
  return layer.route.stack[0]!.handle;
}

function allowed(path: string, method: string, orgRole: string): boolean {
  const res = { status: vi.fn(), json: vi.fn() };
  res.status.mockReturnValue(res);
  const next = vi.fn();
  guardFor(path, method)({ orgRole }, res, next);
  return next.mock.calls.length === 1;
}

describe("agency-side bot-config routes (the AI Assistant belongs to the Super Admin)", () => {
  it.each([
    ["/", "put"],
    ["/enable", "post"],
    ["/disable", "post"],
    ["/mode", "put"],
  ])("%s %s is refused for everyone, a Super Admin included (org_admin when impersonating, org-less otherwise)", (path, method) => {
    expect(allowed(path, method, "platform_admin")).toBe(false);
    expect(allowed(path, method, "org_admin")).toBe(false);
    expect(allowed(path, method, "branch_manager")).toBe(false);
    expect(allowed(path, method, "agent")).toBe(false);
  });

  it.each([
    ["/", "get"],
    ["/webhook", "post"],
    ["/webhook", "delete"],
  ])("%s %s stays open to the agency owner for the Integrations Real-time card", (path, method) => {
    expect(allowed(path, method, "org_admin")).toBe(true);
    expect(allowed(path, method, "platform_admin")).toBe(true);
    expect(allowed(path, method, "agent")).toBe(false);
    expect(allowed(path, method, "branch_manager")).toBe(false);
  });
});
