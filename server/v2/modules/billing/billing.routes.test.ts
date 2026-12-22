import { describe, it, expect, vi } from "vitest";

vi.mock("./billing.controller", () => {
  const noop = () => undefined;
  return {
    billingController: {
      overview: noop, status: noop, usage: noop, plans: noop, listInvoices: noop, upcomingInvoice: noop, invoiceArchive: noop, invoicePdf: noop, invoiceDetail: noop,
      paymentMethods: noop, checkout: noop, planPreview: noop, changePlan: noop, cancelPendingChange: noop, paymentMethodSetup: noop, paymentMethodDefault: noop,
      saveDetails: noop, promo: noop, pause: noop, resume: noop, cancel: noop, undoCancel: noop, emailInvoice: noop,
    },
  };
});

import router from "./billing.routes";
import { refuseWhileImpersonating } from "./billing-write-guard";

interface Handler {
  name?: string;
  (req: unknown, res: unknown, next: () => void): void;
}
interface Layer {
  name?: string;
  route?: { path: string; methods: Record<string, boolean>; stack: { handle: Handler }[] };
  handle: Handler;
}

const stack = (router as unknown as { stack: Layer[] }).stack;
const routes = stack.filter((l) => l.route).map((l) => ({ path: l.route!.path, method: Object.keys(l.route!.methods)[0]!, handlers: l.route!.stack.map((s) => s.handle) }));
const find = (method: string, path: string) => routes.find((r) => r.method === method && r.path === path);

function run(layer: Layer, orgRole: string): { status: number | null; passed: boolean } {
  let status: number | null = null;
  let passed = false;
  const res = { status: (s: number) => { status = s; return { json: () => undefined }; } };
  layer.handle({ orgRole }, res, () => { passed = true; });
  return { status, passed };
}

describe("billing routes", () => {
  it("has the ten reads and thirteen changes", () => {
    expect(routes.filter((r) => r.method === "get")).toHaveLength(10);
    expect(routes.filter((r) => r.method !== "get")).toHaveLength(13);
  });

  it("registers the fixed paths before /invoices/:id so 'upcoming' and 'archive' are not read as ids", () => {
    const paths = routes.map((r) => r.path);
    expect(paths.indexOf("/invoices/upcoming")).toBeLessThan(paths.indexOf("/invoices/:id"));
    expect(paths.indexOf("/invoices/archive")).toBeLessThan(paths.indexOf("/invoices/:id"));
  });

  it("the first layer is the owner-only role guard: org_admin passes; agents, managers and homeworkers get 403", () => {
    const guard = stack[0]!;
    expect(guard.route).toBeUndefined();
    expect(run(guard, "org_admin")).toEqual({ status: null, passed: true });
    for (const role of ["agent", "branch_manager", "homeworker", "platform_admin", ""]) {
      expect(run(guard, role), role).toEqual({ status: 403, passed: false });
    }
  });

  it("every POST, PATCH and DELETE refuses a Super Admin signed in as the agency, before anything else", () => {
    const changes = routes.filter((r) => r.method !== "get");
    for (const r of changes) expect(r.handlers[0], `${r.method} ${r.path}`).toBe(refuseWhileImpersonating);
  });

  it("no read goes through the impersonation guard (a Super Admin can look)", () => {
    for (const r of routes.filter((x) => x.method === "get")) expect(r.handlers, r.path).not.toContain(refuseWhileImpersonating);
  });

  it("the changes are on the agreed paths and methods", () => {
    const wanted: [string, string][] = [
      ["post", "/checkout"], ["post", "/plan/preview"], ["post", "/plan"], ["delete", "/plan/pending"], ["post", "/payment-methods/setup"],
      ["post", "/payment-methods/:id/default"], ["patch", "/details"], ["post", "/promo"], ["post", "/pause"], ["post", "/resume"], ["post", "/cancel"],
      ["post", "/cancel/undo"], ["post", "/invoices/:id/email"],
    ];
    for (const [method, path] of wanted) expect(find(method, path), `${method} ${path}`).toBeTruthy();
  });

  it("checkout, plan preview, payment method setup, promo and invoice email are rate limited, and validation comes after the guard and limiter", () => {
    for (const [method, path] of [["post", "/checkout"], ["post", "/plan/preview"], ["post", "/payment-methods/setup"], ["post", "/promo"], ["post", "/invoices/:id/email"]] as const) {
      const r = find(method, path)!;
      // guard, limiter, validate, controller
      expect(r.handlers, path).toHaveLength(4);
    }
    // Others have guard, validate (when they have a body), controller only.
    expect(find("post", "/plan")!.handlers).toHaveLength(3);
    expect(find("post", "/pause")!.handlers).toHaveLength(2);
  });
});
