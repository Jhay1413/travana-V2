import { describe, it, expect, vi } from "vitest";

vi.mock("./billing-webhook.controller", () => ({ billingWebhookController: { receive: () => undefined } }));

import router from "./billing-webhook.routes";
import { billingWebhookController } from "./billing-webhook.controller";

interface Layer {
  route?: { path: string; methods: Record<string, boolean>; stack: { handle: unknown }[] };
}

describe("billing webhook routes", () => {
  const stack = (router as unknown as { stack: Layer[] }).stack;

  it("exposes only POST /stripe-webhook, straight to the controller (no session auth: the signature is the auth)", () => {
    const routes = stack.filter((l) => l.route);
    expect(routes).toHaveLength(1);
    expect(routes[0]!.route!.path).toBe("/stripe-webhook");
    expect(routes[0]!.route!.methods).toEqual({ post: true });
    expect(routes[0]!.route!.stack).toHaveLength(1);
    expect(routes[0]!.route!.stack[0]!.handle).toBe(billingWebhookController.receive);
  });
});
