import { describe, it, expect, vi } from "vitest";
import type { Request, Response, NextFunction } from "express";

vi.mock("./trip-explorer.controller", () => ({
  tripExplorerController: {
    getItems: vi.fn(), getSummary: vi.fn(), getBoard: vi.fn(), getCalendar: vi.fn(), getOptions: vi.fn(), exportCsv: vi.fn(), exportCsvPost: vi.fn(),
    listViews: vi.fn(), createView: vi.fn(), deleteView: vi.fn(), reassign: vi.fn(),
  },
}));

import router from "./trip-explorer.routes";
import { tripExplorerController as c } from "./trip-explorer.controller";
import { blockReadOnlyClientWrites } from "../../middlewares/auth/block-read-only-roles";

type Handler = (req: Request, res: Response, next: NextFunction) => unknown;
interface Layer { route?: { path: string; methods: Record<string, boolean>; stack: Array<{ handle: Handler }> }; handle: Handler }
const stack = router.stack as unknown as Layer[];
const routes = stack.filter((l) => l.route);
const chain = (method: string, path: string): Handler[] =>
  routes.find((l) => l.route!.path === path && l.route!.methods[method])!.route!.stack.map((s) => s.handle);

function run(handler: Handler, orgRole: string) {
  const res = { status: vi.fn().mockReturnThis(), json: vi.fn().mockReturnThis() };
  const next = vi.fn();
  handler({ orgRole, orgRoles: [orgRole] } as unknown as Request, res as unknown as Response, next);
  return { res, next };
}

describe("trip explorer routes", () => {
  it("exposes exactly the contract's endpoints", () => {
    const defs = routes.map((l) => `${Object.keys(l.route!.methods)[0]} ${l.route!.path}`);
    expect(defs).toEqual([
      "get /items", "get /summary", "get /board", "get /calendar", "get /options", "get /export", "post /export",
      "get /views", "post /views", "delete /views/:id", "post /reassign",
    ]);
  });

  it("refuses writes from the read-only role before any route runs", () => {
    expect(stack[0]!.route).toBeUndefined();
    expect(stack[0]!.handle).toBe(blockReadOnlyClientWrites);
  });

  it("validates every endpoint that takes input, and ends at the controller", () => {
    for (const [method, path, handler] of [
      ["get", "/items", c.getItems], ["get", "/summary", c.getSummary], ["get", "/board", c.getBoard], ["get", "/calendar", c.getCalendar],
      ["get", "/export", c.exportCsv], ["post", "/export", c.exportCsvPost], ["post", "/views", c.createView], ["delete", "/views/:id", c.deleteView],
    ] as const) {
      const h = chain(method, path);
      expect(h, `${method} ${path}`).toHaveLength(2);
      expect(h[1]).toBe(handler);
    }
    expect(chain("get", "/options")).toEqual([c.getOptions]);
    expect(chain("get", "/views")).toEqual([c.listViews]);
  });

  it("reassign sits behind the role guard (admins and shop managers), then validation", () => {
    const h = chain("post", "/reassign");
    expect(h).toHaveLength(3);
    expect(h[2]).toBe(c.reassign);
    for (const role of ["org_admin", "branch_manager", "platform_admin"]) expect(run(h[0]!, role).next).toHaveBeenCalledOnce();
    for (const role of ["agent", "homeworker", "social_media_manager", "referral_agent"]) {
      const { res, next } = run(h[0]!, role);
      expect(res.status).toHaveBeenCalledWith(403);
      expect(next).not.toHaveBeenCalled();
    }
  });
});
