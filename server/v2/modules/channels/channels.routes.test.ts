import { describe, it, expect, vi } from "vitest";
import type { Router } from "express";

vi.mock("./channels.controller", () => ({
  channelsController: {
    list: vi.fn(), types: vi.fn(), status: vi.fn(), health: vi.fn(), activity: vi.fn(),
    setUpWorkspace: vi.fn(), createConnectToken: vi.fn(), delegateConnect: vi.fn(), whatsappStatus: vi.fn(), remove: vi.fn(),
  },
}));

import router from "./channels.routes";
import { channelsController as c } from "./channels.controller";

interface Layer { route?: { path: string; methods: Record<string, boolean>; stack: { handle: unknown }[] } }
const layers = () => (router as Router as unknown as { stack: Layer[] }).stack.filter((l) => l.route);
const find = (path: string, method: string) => layers().find((l) => l.route?.path === path && l.route.methods[method]);

describe("channels routes", () => {
  it("GET /activity ends in the activity controller and sits before the /:channelId param route", () => {
    expect(find("/activity", "get")?.route?.stack.at(-1)?.handle).toBe(c.activity);
    const order = layers().map((l) => l.route?.path);
    expect(order.indexOf("/activity")).toBeLessThan(order.indexOf("/:channelId"));
  });

  it("POST /workspace ends in the set-up controller", () => {
    expect(find("/workspace", "post")?.route?.stack.at(-1)?.handle).toBe(c.setUpWorkspace);
  });

  it("the connect-token route validates its body before the controller", () => {
    expect(find("/connect-token", "post")?.route?.stack).toHaveLength(2);
    expect(find("/connect-token", "post")?.route?.stack.at(-1)?.handle).toBe(c.createConnectToken);
  });
});
