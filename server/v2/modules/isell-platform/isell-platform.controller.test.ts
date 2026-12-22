import { beforeEach, describe, expect, it, vi } from "vitest";
import express from "express";
import type { AddressInfo } from "node:net";
import type { Server } from "node:http";
import { errorHandler } from "../../middlewares/error.middleware";

const mocks = vi.hoisted(() => ({
  tokens: { listPlatform: vi.fn(), createPlatform: vi.fn(), revokePlatform: vi.fn() },
  routine: { getConfig: vi.fn(), saveConfig: vi.fn(), sendTest: vi.fn() },
  settings: { adminPanel: vi.fn(), setMode: vi.fn(), update: vi.fn(), markConnected: vi.fn(), pauseByAdmin: vi.fn(), resume: vi.fn(), ownerView: vi.fn() },
}));
const ACTOR = { userId: "admin-1", ipAddress: null, userAgent: null, impersonating: false };
vi.mock("../integration-token/integration-token.service", () => ({ integrationTokenService: mocks.tokens }));
vi.mock("../grok-routine/grok-routine-platform.service", () => ({ grokRoutinePlatformService: mocks.routine }));
vi.mock("../isell-settings/isell-settings.service", () => ({ isellSettingsService: mocks.settings }));
vi.mock("../../utils/request-actor", () => ({ getRequestActor: () => ACTOR }));
vi.mock("../../utils/scope", () => ({ getScope: () => ({ orgId: "org-1", userId: "u1" }) }));
vi.mock("../../middlewares/auth", () => ({
  isAuthenticated: (_req: unknown, _res: unknown, next: () => void) => next(),
  requirePlatformAdmin: (_req: unknown, _res: unknown, next: () => void) => next(),
}));

import platformRoutes from "./isell-platform.routes";
import { isellSettingsController } from "../isell-settings/isell-settings.controller";
import { isellModeValidator, isellOrgParamsValidator, isellPauseValidator, isellUpdateValidator } from "../isell-settings/isell-settings.validator";
import { validate } from "../../middlewares/validation.middleware";

const ORG = "3f2b8a2e-7c1d-4f5e-9a3b-0d1e2f3a4b5c";
const TOKEN_ID = "9a1b2c3d-4e5f-4a6b-8c7d-0e1f2a3b4c5d";
let server: Server;
let base = "";

async function start() {
  const app = express();
  app.use(express.json());
  app.use("/platform/isell-platform", platformRoutes);
  // The per-agency routes as platform-admin.routes mounts them.
  const org = express.Router();
  org.get("/:id/isell", validate(isellOrgParamsValidator), isellSettingsController.adminGet);
  org.put("/:id/isell/mode", validate(isellModeValidator), isellSettingsController.adminSetMode);
  org.patch("/:id/isell", validate(isellUpdateValidator), isellSettingsController.adminUpdate);
  org.post("/:id/isell/connect", validate(isellOrgParamsValidator), isellSettingsController.adminConnect);
  org.post("/:id/isell/pause", validate(isellPauseValidator), isellSettingsController.adminPause);
  org.post("/:id/isell/resume", validate(isellOrgParamsValidator), isellSettingsController.adminResume);
  app.use("/platform/organizations", org);
  app.use(errorHandler);
  await new Promise<void>((resolve) => { server = app.listen(0, resolve); });
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/platform`;
}

beforeEach(async () => {
  vi.resetAllMocks();
  if (server) await new Promise<void>((r) => server.close(() => r()));
  await start();
});

const send = (method: string, path: string, body?: unknown) =>
  fetch(`${base}${path}`, { method, headers: { "Content-Type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) });

const PANEL = { mode: "platform", platformStatus: "connected" };

describe("Super Admin: platform token", () => {
  it("create answers 201 with the one-time token, never cached, with the acting admin passed to the service", async () => {
    mocks.tokens.createPlatform.mockResolvedValue({ id: TOKEN_ID, name: "Grok", prefix: "ab12cd34", token: "trv_ab12cd34_secret" });
    const res = await send("POST", "/isell-platform/tokens", { name: "Grok" });
    expect(res.status).toBe(201);
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect((await res.json()).data.token).toBe("trv_ab12cd34_secret");
    expect(mocks.tokens.createPlatform).toHaveBeenCalledWith(ACTOR, "Grok");
  });

  it("create refuses an unknown field (never a password) and a blank name", async () => {
    expect((await send("POST", "/isell-platform/tokens", { name: "Grok", password: "x" })).status).toBe(400);
    expect((await send("POST", "/isell-platform/tokens", { name: " " })).status).toBe(400);
    expect(mocks.tokens.createPlatform).not.toHaveBeenCalled();
  });

  it("list and revoke", async () => {
    mocks.tokens.listPlatform.mockResolvedValue([]);
    expect((await send("GET", "/isell-platform/tokens")).status).toBe(200);
    mocks.tokens.revokePlatform.mockResolvedValue({ id: TOKEN_ID, revokedAt: "2026-12-18T10:00:00.000Z" });
    const res = await send("DELETE", `/isell-platform/tokens/${TOKEN_ID}`);
    expect(res.status).toBe(200);
    expect(mocks.tokens.revokePlatform).toHaveBeenCalledWith(ACTOR, TOKEN_ID);
    expect((await send("DELETE", "/isell-platform/tokens/not-a-uuid")).status).toBe(400);
  });
});

describe("Super Admin: platform routine", () => {
  it("get returns the masked view, never cached", async () => {
    mocks.routine.getConfig.mockResolvedValue({ hasUrl: true, urlPreview: "https://x/…abcd", hasSecret: true, enabled: true });
    const res = await send("GET", "/isell-platform/routine");
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect((await res.json()).data.hasSecret).toBe(true);
  });

  it("save maps blank to null, keeps omitted as undefined and passes the actor", async () => {
    mocks.routine.saveConfig.mockResolvedValue({ enabled: true });
    await send("PUT", "/isell-platform/routine", { webhook_url: "  ", enabled: false });
    expect(mocks.routine.saveConfig).toHaveBeenLastCalledWith({ webhookUrl: null, secret: undefined, enabled: false }, ACTOR);
    await send("PUT", "/isell-platform/routine", { secret: "a-long-enough-secret-1", enabled: true });
    expect(mocks.routine.saveConfig).toHaveBeenLastCalledWith({ webhookUrl: undefined, secret: "a-long-enough-secret-1", enabled: true }, ACTOR);
  });

  it("save validates the shape: https only, a secret of at least 16 characters, enabled required", async () => {
    expect((await send("PUT", "/isell-platform/routine", { webhook_url: "http://x.test/a", enabled: false })).status).toBe(400);
    expect((await send("PUT", "/isell-platform/routine", { secret: "short", enabled: false })).status).toBe(400);
    expect((await send("PUT", "/isell-platform/routine", { webhook_url: "https://x.test/a" })).status).toBe(400);
    expect(mocks.routine.saveConfig).not.toHaveBeenCalled();
  });

  it("test answers with the outcome", async () => {
    mocks.routine.sendTest.mockResolvedValue({ ok: false, status: "failed", httpStatus: 401, error: "Grok answered HTTP 401" });
    const res = await send("POST", "/isell-platform/routine/test", {});
    expect(res.status).toBe(200);
    expect((await res.json()).data).toMatchObject({ ok: false, httpStatus: 401 });
  });
});

describe("Super Admin: one agency's iSell settings", () => {
  it("reads the panel", async () => {
    mocks.settings.adminPanel.mockResolvedValue(PANEL);
    const res = await send("GET", `/organizations/${ORG}/isell`);
    expect((await res.json()).data).toEqual(PANEL);
    expect(mocks.settings.adminPanel).toHaveBeenCalledWith(ORG);
  });

  it("mode, label and cap, connect, pause (with reason) and resume go to the service with the actor", async () => {
    mocks.settings.setMode.mockResolvedValue(PANEL);
    mocks.settings.update.mockResolvedValue(PANEL);
    mocks.settings.markConnected.mockResolvedValue(PANEL);
    mocks.settings.pauseByAdmin.mockResolvedValue(PANEL);
    mocks.settings.resume.mockResolvedValue(PANEL);
    expect((await send("PUT", `/organizations/${ORG}/isell/mode`, { mode: "platform" })).status).toBe(200);
    expect(mocks.settings.setMode).toHaveBeenCalledWith(ORG, "platform", ACTOR);
    expect((await send("PATCH", `/organizations/${ORG}/isell`, { vaultLabel: "iSell - Acme", dailyCap: 150 })).status).toBe(200);
    expect(mocks.settings.update).toHaveBeenCalledWith(ORG, { vaultLabel: "iSell - Acme", dailyCap: 150 }, ACTOR);
    expect((await send("POST", `/organizations/${ORG}/isell/connect`, {})).status).toBe(200);
    expect(mocks.settings.markConnected).toHaveBeenCalledWith(ORG, ACTOR);
    expect((await send("POST", `/organizations/${ORG}/isell/pause`, { reason: "needs_mfa" })).status).toBe(200);
    expect(mocks.settings.pauseByAdmin).toHaveBeenCalledWith(ORG, "needs_mfa", ACTOR);
    expect((await send("POST", `/organizations/${ORG}/isell/resume`, {})).status).toBe(200);
    expect(mocks.settings.resume).toHaveBeenCalledWith(ORG, ACTOR);
  });

  it("an iSell password in ANY of these bodies is a 400 and the service is never reached", async () => {
    for (const [method, path, body] of [
      ["PUT", `/organizations/${ORG}/isell/mode`, { mode: "platform", password: "hunter2" }],
      ["PATCH", `/organizations/${ORG}/isell`, { vaultLabel: "x", isell_password: "hunter2" }],
      ["POST", `/organizations/${ORG}/isell/pause`, { reason: "captcha", password: "hunter2" }],
    ] as const) {
      expect((await send(method, path, body)).status, path).toBe(400);
    }
    expect(mocks.settings.setMode).not.toHaveBeenCalled();
    expect(mocks.settings.update).not.toHaveBeenCalled();
    expect(mocks.settings.pauseByAdmin).not.toHaveBeenCalled();
  });

  it("a bad mode or a non-UUID agency is a 400", async () => {
    expect((await send("PUT", `/organizations/${ORG}/isell/mode`, { mode: "magic" })).status).toBe(400);
    expect((await send("GET", "/organizations/nope/isell")).status).toBe(400);
  });
});

describe("owner read view", () => {
  it("is never cached", async () => {
    mocks.settings.ownerView.mockResolvedValue({ mode: "platform", explicit: true, platform: null });
    const app = express();
    app.get("/mine", isellSettingsController.ownerView);
    const s = await new Promise<Server>((resolve) => { const x = app.listen(0, () => resolve(x)); });
    const res = await fetch(`http://127.0.0.1:${(s.address() as AddressInfo).port}/mine`);
    expect(res.headers.get("cache-control")).toBe("no-store");
    await new Promise<void>((r) => s.close(() => r()));
  });
});
