import { beforeEach, describe, expect, it, vi } from "vitest";
import express from "express";
import type { AddressInfo } from "node:net";
import type { Server } from "node:http";
import { errorHandler } from "../../middlewares/error.middleware";
import { AppError } from "../../utils/error-handler";

const mocks = vi.hoisted(() => ({ service: { getConfig: vi.fn(), saveConfig: vi.fn(), sendTest: vi.fn() } }));
vi.mock("./grok-routine.service", () => ({ grokRoutineService: mocks.service }));

import routes from "./grok-routine.routes";

// The real router (owner gate, validator, limiter, controller) over HTTP, with the service mocked.
let server: Server;
let base = "";
let role = "org_admin";
const skipFlags: boolean[] = [];

async function start() {
  const app = express();
  app.use(express.json());
  app.use((req, res, next) => {
    req.orgId = "org-1";
    req.orgRole = role;
    res.on("finish", () => skipFlags.push(res.locals.skipResponseLog === true));
    next();
  });
  app.use("/api/v2/grok-routine", routes);
  app.use(errorHandler);
  await new Promise<void>((resolve) => { server = app.listen(0, resolve); });
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/v2/grok-routine`;
}

beforeEach(async () => {
  vi.resetAllMocks();
  role = "org_admin";
  if (server) await new Promise<void>((r) => server.close(() => r()));
  await start();
});

const send = (path: string, method: string, body?: unknown) =>
  fetch(`${base}${path}`, { method, headers: { "Content-Type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) });

describe("owner gate", () => {
  it("only org_admin: everyone else gets 403 on every endpoint", async () => {
    role = "agent";
    for (const [path, method] of [["", "GET"], ["", "PUT"], ["/test", "POST"]] as const) {
      expect((await send(path, method, method === "GET" ? undefined : {})).status).toBe(403);
    }
    expect(mocks.service.getConfig).not.toHaveBeenCalled();
  });
});

describe("GET", () => {
  it("returns the config view (never a secret field)", async () => {
    mocks.service.getConfig.mockResolvedValue({ webhookUrl: "https://x.test/h", enabled: true, hasSecret: true, lastTriggeredAt: null, lastStatus: null, lastError: null, pendingRequests: 0, noReplyRequests: 0 });
    const res = await send("", "GET");
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.data).toMatchObject({ hasSecret: true });
    expect(JSON.stringify(body)).not.toMatch(/secret"\s*:\s*"/);
  });
});

describe("PUT", () => {
  it("passes webhook_url, secret and enabled to the service", async () => {
    mocks.service.saveConfig.mockResolvedValue({ hasSecret: true });
    const res = await send("", "PUT", { webhook_url: "https://x.test/hook", secret: "0123456789abcdef0123", enabled: true });
    expect(res.status).toBe(200);
    expect(mocks.service.saveConfig).toHaveBeenCalledWith(expect.objectContaining({ orgId: "org-1" }), { webhookUrl: "https://x.test/hook", secret: "0123456789abcdef0123", enabled: true });
  });

  it("the secret is optional on update; a blank URL clears it", async () => {
    mocks.service.saveConfig.mockResolvedValue({});
    expect((await send("", "PUT", { webhook_url: "", enabled: false })).status).toBe(200);
    expect(mocks.service.saveConfig.mock.calls[0][1]).toEqual({ webhookUrl: null, secret: undefined, enabled: false });
  });

  it("leaving the address out keeps the saved one (undefined), unlike null or blank which clear it", async () => {
    mocks.service.saveConfig.mockResolvedValue({});
    expect((await send("", "PUT", { enabled: false })).status).toBe(200);
    expect(mocks.service.saveConfig.mock.calls[0][1]).toEqual({ webhookUrl: undefined, secret: undefined, enabled: false });
    expect((await send("", "PUT", { webhook_url: null, enabled: false })).status).toBe(200);
    expect(mocks.service.saveConfig.mock.calls[1][1].webhookUrl).toBeNull();
  });

  it("keeps its replies out of the request log", async () => {
    mocks.service.getConfig.mockResolvedValue({});
    skipFlags.length = 0;
    const res = await send("", "GET");
    expect(res.status).toBe(200);
    expect(skipFlags).toEqual([true]);
  });

  it("400 for http URLs, short secrets and a missing enabled flag, without reaching the service", async () => {
    expect((await send("", "PUT", { webhook_url: "http://x.test/h", enabled: false })).status).toBe(400);
    expect((await send("", "PUT", { webhook_url: "https://x.test/h", secret: "short", enabled: false })).status).toBe(400);
    expect((await send("", "PUT", { webhook_url: "https://x.test/h" })).status).toBe(400);
    expect(mocks.service.saveConfig).not.toHaveBeenCalled();
  });

  it("a private URL refused by the service is a 400", async () => {
    mocks.service.saveConfig.mockRejectedValue(new AppError("Webhook URL must be an https address on the public internet", 400));
    expect((await send("", "PUT", { webhook_url: "https://10.0.0.5/h", enabled: false })).status).toBe(400);
  });
});

describe("POST /test", () => {
  it("returns the delivery result", async () => {
    mocks.service.sendTest.mockResolvedValue({ ok: true, status: "sent", httpStatus: 200, error: null });
    const res = await send("/test", "POST", {});
    expect(res.status).toBe(200);
    expect((await res.json()).data).toMatchObject({ ok: true, httpStatus: 200 });
  });

  it("is rate limited to 5 a minute", async () => {
    mocks.service.sendTest.mockResolvedValue({ ok: true, status: "sent", httpStatus: 200, error: null });
    const statuses: number[] = [];
    for (let i = 0; i < 7; i++) statuses.push((await send("/test", "POST", {})).status);
    // The limiter is module-wide and the test above already used one send, so 4 or 5 get through, never more.
    expect(statuses.filter((s) => s === 200).length).toBeLessThanOrEqual(5);
    expect(statuses.filter((s) => s === 200).length).toBeGreaterThanOrEqual(4);
    expect(statuses.slice(-2)).toEqual([429, 429]);
  });
});
