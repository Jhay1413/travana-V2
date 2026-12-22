import { describe, expect, it, vi } from "vitest";

vi.mock("./isell-import.controller", () => ({ isellImportController: { create: vi.fn(), preview: vi.fn(), availability: vi.fn(), list: vi.fn(), get: vi.fn(), resolve: vi.fn(), cancel: vi.fn() } }));

vi.mock("./isell-operator-alias.controller", () => ({ isellOperatorAliasController: { list: vi.fn(), remember: vi.fn(), remove: vi.fn() } }));

import { blockReadOnlyClientWrites } from "../../middlewares/auth/block-read-only-roles";
import { noResponseLog } from "../../middlewares/no-response-log";
import router from "./isell-import.routes";

interface Layer {
  handle: unknown;
  route?: { path: string; methods: Record<string, boolean> };
}
const layers = router.stack as unknown as Layer[];

function allowed(roles: string[], primary = roles[0]): boolean {
  const gates = layers.filter((l) => !l.route).map((l) => l.handle as (req: unknown, res: unknown, next: () => void) => void);
  let passed = true;
  const res = { status: () => ({ json: () => undefined }), json: () => undefined };
  for (const gate of gates.slice(2)) {
    let went = false;
    gate({ orgRole: primary, orgRoles: roles, method: "POST" }, res, () => (went = true));
    if (!went) passed = false;
  }
  return passed;
}

describe("isell-imports router", () => {
  it("keeps replies out of the log, blocks read-only roles' writes, then checks the role", () => {
    const middleware = layers.filter((l) => !l.route).map((l) => l.handle);
    expect(middleware[0]).toBe(noResponseLog);
    expect(middleware[1]).toBe(blockReadOnlyClientWrites);
    expect(middleware).toHaveLength(4);
  });

  it("declares exactly the ten routes", () => {
    const routes = layers.filter((l) => l.route).map((l) => `${Object.keys(l.route!.methods)[0].toUpperCase()} ${l.route!.path}`);
    expect(routes).toEqual(["POST /", "GET /", "POST /preview", "GET /availability", "POST /operator-aliases", "GET /operator-aliases", "DELETE /operator-aliases/:id", "GET /:id", "POST /:id/resolve", "POST /:id/cancel"]);
  });

  it("lets the owner, shop managers and agents in", () => {
    for (const role of ["org_admin", "branch_manager", "agent"]) expect(allowed([role]), role).toBe(true);
  });

  it("keeps homeworkers (even next to the agent role), referral agents and social media managers out", () => {
    expect(allowed(["homeworker"])).toBe(false);
    expect(allowed(["agent", "homeworker"], "agent")).toBe(false);
    expect(allowed(["referral_agent"])).toBe(false);
    expect(allowed(["social_media_manager"])).toBe(false);
  });
});
