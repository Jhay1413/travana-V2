import { beforeEach, describe, expect, it, vi } from "vitest";
import express from "express";
import type { AddressInfo } from "node:net";
import type { Server } from "node:http";
import { errorHandler } from "../../middlewares/error.middleware";

const mocks = vi.hoisted(() => ({
  creds: { view: vi.fn(), save: vi.fn(), remove: vi.fn(), testLogin: vi.fn(), confirmTradingName: vi.fn(), resetTradingName: vi.fn() },
}));
const ACTOR = { userId: "admin-1", ipAddress: null, userAgent: null, impersonating: false };
vi.mock("./isell-credentials.service", () => ({ isellCredentialsService: mocks.creds }));
vi.mock("../../utils/request-actor", () => ({ getRequestActor: () => ACTOR }));
vi.mock("../../utils/scope", () => ({ getScope: () => ({ orgId: "org-own", userId: "u1" }) }));

import { isellCredentialsController as c } from "./isell-credentials.controller";
import { isellCredentialsValidator, isellOrgParamsValidator, isellOwnerCredentialsValidator } from "./isell-settings.validator";
import { validate } from "../../middlewares/validation.middleware";
import { noResponseLog } from "../../middlewares/no-response-log";

const ORG = "3f2b8a2e-7c1d-4f5e-9a3b-0d1e2f3a4b5c";
const VIEW = { hasCredentials: true, usernameHint: "ag***r", setAt: null, setBy: null, status: "connected", pausedReason: null, tradingNameSeen: null, tradingNameExpected: null, tradingNameConfirmedAt: null };
let server: Server;
let base = "";

async function start() {
  const app = express();
  app.use(express.json());
  const owner = express.Router();
  owner.use(noResponseLog);
  owner.get("/credentials", c.get);
  owner.put("/credentials", validate(isellOwnerCredentialsValidator), c.save);
  owner.delete("/credentials", c.remove);
  owner.post("/test-login", c.testLogin);
  app.use("/owner", owner);
  const org = express.Router();
  org.put("/:id/isell/credentials", validate(isellCredentialsValidator), c.save);
  org.get("/:id/isell/credentials", validate(isellOrgParamsValidator), c.get);
  org.delete("/:id/isell/credentials", validate(isellOrgParamsValidator), c.remove);
  org.post("/:id/isell/test-login", validate(isellOrgParamsValidator), c.testLogin);
  org.post("/:id/isell/confirm-trading-name", validate(isellOrgParamsValidator), c.confirmTradingName);
  org.post("/:id/isell/reset-trading-name", validate(isellOrgParamsValidator), c.resetTradingName);
  app.use("/platform/organizations", org);
  app.use(errorHandler);
  await new Promise<void>((resolve) => {
    server = app.listen(0, resolve);
  });
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
}

const call = (method: string, path: string, body?: unknown) =>
  fetch(`${base}${path}`, { method, headers: { "Content-Type": "application/json" }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });

beforeEach(async () => {
  vi.resetAllMocks();
  Object.values(mocks.creds).forEach((fn) => fn.mockResolvedValue(VIEW));
  if (server) await new Promise((resolve) => server.close(resolve));
  await start();
});

describe("owner credentials routes", () => {
  it("PUT saves for the caller's OWN agency (never one named in the body) as the owner", async () => {
    const res = await call("PUT", "/owner/credentials", { username: "agency.user", password: "right-password" });
    expect(res.status).toBe(200);
    expect(mocks.creds.save).toHaveBeenCalledWith("org-own", { username: "agency.user", password: "right-password" }, { kind: "owner", actor: ACTOR });
    expect(res.headers.get("cache-control")).toBe("no-store");
    const text = await res.text();
    expect(text).not.toContain("right-password");
    expect(text).not.toContain("agency.user");
  });

  it("refuses an unknown key (an orgId, a token) and a missing or empty field", async () => {
    for (const body of [{ username: "u", password: "p", orgId: ORG }, { username: "u" }, { password: "p" }, { username: "", password: "p" }, { username: "u", password: "x".repeat(51) }, {}]) {
      const res = await call("PUT", "/owner/credentials", body);
      expect(res.status, JSON.stringify(body)).toBe(400);
    }
    expect(mocks.creds.save).not.toHaveBeenCalled();
  });

  it("GET, DELETE and test-login act on the caller's agency", async () => {
    expect((await call("GET", "/owner/credentials")).status).toBe(200);
    expect((await call("DELETE", "/owner/credentials")).status).toBe(200);
    expect((await call("POST", "/owner/test-login")).status).toBe(200);
    expect(mocks.creds.view).toHaveBeenCalledWith("org-own");
    expect(mocks.creds.remove).toHaveBeenCalledWith("org-own", { kind: "owner", actor: ACTOR });
    expect(mocks.creds.testLogin).toHaveBeenCalledWith("org-own", { kind: "owner", actor: ACTOR });
  });
});

describe("Super Admin credentials routes", () => {
  it("act on the agency in the URL as a platform caller", async () => {
    expect((await call("PUT", `/platform/organizations/${ORG}/isell/credentials`, { username: "u", password: "p" })).status).toBe(200);
    expect(mocks.creds.save).toHaveBeenCalledWith(ORG, { username: "u", password: "p" }, { kind: "platform", actor: ACTOR });
    expect((await call("POST", `/platform/organizations/${ORG}/isell/test-login`)).status).toBe(200);
    expect(mocks.creds.testLogin).toHaveBeenCalledWith(ORG, { kind: "platform", actor: ACTOR });
    expect((await call("POST", `/platform/organizations/${ORG}/isell/confirm-trading-name`)).status).toBe(200);
    expect(mocks.creds.confirmTradingName).toHaveBeenCalledWith(ORG, { kind: "platform", actor: ACTOR });
    expect((await call("POST", `/platform/organizations/${ORG}/isell/reset-trading-name`)).status).toBe(200);
    expect(mocks.creds.resetTradingName).toHaveBeenCalledWith(ORG, { kind: "platform", actor: ACTOR });
    expect((await call("DELETE", `/platform/organizations/${ORG}/isell/credentials`)).status).toBe(200);
  });

  it("refuses a bad agency id", async () => {
    expect((await call("PUT", "/platform/organizations/not-a-uuid/isell/credentials", { username: "u", password: "p" })).status).toBe(400);
    expect(mocks.creds.save).not.toHaveBeenCalled();
  });
});
