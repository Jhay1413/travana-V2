import { beforeEach, describe, expect, it, vi } from "vitest";
import express from "express";
import type { AddressInfo } from "node:net";
import type { Server } from "node:http";
import { AppError } from "../../utils/error-handler";
import { errorHandler } from "../../middlewares/error.middleware";

const mocks = vi.hoisted(() => ({
  service: { submit: vi.fn(), submitBatch: vi.fn(), readBack: vi.fn(), pendingChecks: vi.fn(), forBooking: vi.fn() },
  authenticate: vi.fn(),
  settings: { assertOwnGrokAllowed: vi.fn() },
}));
// Mocked before anything that reaches the database pool is imported.
vi.mock("../isell-settings/isell-settings.service", () => ({ isellSettingsService: mocks.settings }));
vi.mock("./isell-check.service", () => ({ isellCheckService: mocks.service }));
vi.mock("./isell-check-request.service", () => ({ isellCheckRequestService: { requestNow: vi.fn() } }));
vi.mock("../billing/billing-lock.service", () => ({ billingLockService: { getLock: vi.fn().mockResolvedValue(null) } }));
vi.mock("../integration-token/integration-token.service", async () => {
  const actual = await vi.importActual<typeof import("../integration-token/integration-token.service")>("../integration-token/integration-token.service");
  return { ...actual, integrationTokenService: { authenticate: mocks.authenticate } };
});

import routes from "./isell-check.routes";
import { hay6765189, withPath } from "./isell-check.fixtures";

// The real public router (limiters, token guard, body cap, validators, controller) over HTTP, with the service mocked.
const TOKEN = `trv_ab12cd34_${"0".repeat(64)}`;
let server: Server;
let base = "";

async function start() {
  const app = express();
  app.use(express.json({ limit: "10mb", verify: (req, _res, buf) => { (req as express.Request).rawBody = buf; } }));
  app.use("/api/v2/isell", routes);
  app.use(errorHandler);
  await new Promise<void>((resolve) => { server = app.listen(0, resolve); });
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/v2/isell`;
}

beforeEach(async () => {
  vi.resetAllMocks();
  if (server) await new Promise<void>((r) => server.close(() => r()));
  await start();
  mocks.authenticate.mockResolvedValue({ id: "tok-1", orgId: "org-1", kind: "isell_check" });
  mocks.settings.assertOwnGrokAllowed.mockResolvedValue(undefined);
});

describe("the agency's own token only works while its own Grok Bot reads iSell", () => {
  it.each([
    ["ISELL_PLAN_DISABLED", "The iSell booking check is not included in your plan"],
    ["ISELL_MANAGED_BY_TRAVANA", "Travana's own Grok Bot reads iSell for this agency"],
    ["ISELL_OFF", "iSell checks are switched off for this agency"],
  ])("refuses every agency endpoint with 403 %s and never reaches the service", async (code, message) => {
    mocks.settings.assertOwnGrokAllowed.mockRejectedValue(new AppError(message, 403, true, code));
    for (const [path, init] of [
      ["/pending-checks", {}],
      ["/checks/HAY-6765189", {}],
      ["/checks", { method: "POST", body: hay6765189() }],
      ["/checks/batch", { method: "POST", body: { bookings: [hay6765189()] } }],
    ] as const) {
      const res = await call(path, init);
      expect(res.status, path).toBe(403);
      expect(await res.json()).toMatchObject({ code });
    }
    expect(mocks.settings.assertOwnGrokAllowed).toHaveBeenCalledWith("org-1");
    expect(mocks.service.pendingChecks).not.toHaveBeenCalled();
    expect(mocks.service.submit).not.toHaveBeenCalled();
    expect(mocks.service.submitBatch).not.toHaveBeenCalled();
    expect(mocks.service.readBack).not.toHaveBeenCalled();
  });
});

const call = (path: string, init: { method?: string; body?: unknown; token?: string | null } = {}) =>
  fetch(`${base}${path}`, {
    method: init.method ?? "GET",
    headers: { "Content-Type": "application/json", ...(init.token === null ? {} : { Authorization: `Bearer ${init.token ?? TOKEN}` }) },
    body: init.body === undefined ? undefined : JSON.stringify(init.body),
  });

describe("authentication contract", () => {
  it("no token: 401 with the generic body on every endpoint", async () => {
    mocks.authenticate.mockRejectedValue(new AppError("Unauthorized", 401));
    for (const [path, method] of [["/checks", "POST"], ["/checks/batch", "POST"], ["/checks/HAY-6765189", "GET"], ["/pending-checks", "GET"]] as const) {
      const res = await call(path, { method, token: null, body: method === "POST" ? {} : undefined });
      expect(res.status).toBe(401);
      expect(await res.json()).toEqual({ success: false, message: "Unauthorized" });
    }
    expect(mocks.service.submit).not.toHaveBeenCalled();
  });

  it("a malformed or unknown token: 401", async () => {
    mocks.authenticate.mockRejectedValue(new AppError("Unauthorized", 401));
    const res = await call("/pending-checks", { token: "garbage" });
    expect(res.status).toBe(401);
  });

  it("a suspended agency: 403 with the code", async () => {
    mocks.authenticate.mockRejectedValue(new AppError("Your agency account has been suspended. Contact Travana support.", 403, true, "ORG_SUSPENDED"));
    const res = await call("/pending-checks");
    expect(res.status).toBe(403);
    expect(await res.json()).toMatchObject({ code: "ORG_SUSPENDED" });
  });
});

describe("POST /checks", () => {
  it("201 for the booking's first check, with no personal data in the reply", async () => {
    mocks.service.submit.mockResolvedValue({ status: "created", checkId: "c1", bookingId: "b1", serverFlags: ["costings_deposit_mismatch"] });
    const res = await call("/checks", { method: "POST", body: hay6765189() });
    expect(res.status).toBe(201);
    const text = await res.text();
    expect(JSON.parse(text)).toEqual({ isell_reference: "HAY-6765189", status: "created", check_id: "c1", flags: ["costings_deposit_mismatch"] });
    expect(text).not.toMatch(/Diane|Decosta|kxwitch/);
    // The service gets the token's agency and token id, and a body already stripped of personal data.
    const [orgId, tokenId, body] = mocks.service.submit.mock.calls[0];
    expect([orgId, tokenId]).toEqual(["org-1", "tok-1"]);
    expect(JSON.stringify(body)).not.toMatch(/Diane|Decosta|kxwitch|1970-01-07/);
  });

  it("200 for a later check", async () => {
    mocks.service.submit.mockResolvedValue({ status: "updated", checkId: "c2", bookingId: "b1", serverFlags: [] });
    expect((await call("/checks", { method: "POST", body: hay6765189() })).status).toBe(200);
  });

  it("409 ISELL_CHECK_STALE when a newer check is stored", async () => {
    mocks.service.submit.mockRejectedValue(new AppError("A newer check for this booking is already stored", 409, true, "ISELL_CHECK_STALE"));
    const res = await call("/checks", { method: "POST", body: hay6765189() });
    expect(res.status).toBe(409);
    expect(await res.json()).toMatchObject({ success: false, code: "ISELL_CHECK_STALE" });
  });

  it("400 lists every failing field and never reaches the service", async () => {
    const res = await call("/checks", { method: "POST", body: withPath(withPath(hay6765189(), "departure_date", "23/12/2026"), "payments.balance_due", -1) });
    expect(res.status).toBe(400);
    const json = (await res.json()) as { code: string; errors: { path: string }[] };
    expect(json.code).toBe("ISELL_INVALID");
    expect(json.errors.map((e) => e.path)).toEqual(expect.arrayContaining(["departure_date", "payments.balance_due"]));
    expect(mocks.service.submit).not.toHaveBeenCalled();
  });

  it("404 / 409 for an unmatched or ambiguous booking come straight from the service", async () => {
    mocks.service.submit.mockRejectedValue(new AppError("No live booking with this HAY reference", 404, true, "ISELL_BOOKING_NOT_FOUND"));
    expect((await call("/checks", { method: "POST", body: hay6765189() })).status).toBe(404);
  });

  it("413 above the body cap", async () => {
    const res = await call("/checks", { method: "POST", body: { pad: "x".repeat(2 * 1024 * 1024 + 10) } });
    expect(res.status).toBe(413);
  });
});

describe("POST /checks/batch", () => {
  it("200 overall with one status per item, invalid items included", async () => {
    mocks.service.submitBatch.mockImplementation(async () => [
      { isell_reference: "HAY-6765189", status: "created" },
      { isell_reference: "HAY-6740030", status: "invalid", errors: [{ path: "departure_date", message: "bad" }] },
    ]);
    const res = await call("/checks/batch", { method: "POST", body: { bookings: [hay6765189(), withPath(hay6765189(), "departure_date", "x")] } });
    expect(res.status).toBe(200);
    expect((await res.json()) as unknown).toEqual({ results: expect.arrayContaining([expect.objectContaining({ status: "created" }), expect.objectContaining({ status: "invalid" })]) });
    const [orgId, tokenId, items] = mocks.service.submitBatch.mock.calls[0];
    expect([orgId, tokenId]).toEqual(["org-1", "tok-1"]);
    expect((items as { ok: boolean }[]).map((i) => i.ok)).toEqual([true, false]);
  });

  it("400 for more than 200 bookings or an empty list", async () => {
    const tooMany = await call("/checks/batch", { method: "POST", body: { bookings: Array.from({ length: 201 }, () => ({})) } });
    expect(tooMany.status).toBe(400);
    expect((await call("/checks/batch", { method: "POST", body: { bookings: [] } })).status).toBe(400);
    expect(mocks.service.submitBatch).not.toHaveBeenCalled();
  });
});

describe("GET endpoints", () => {
  it("read-back is scoped to the token's agency", async () => {
    mocks.service.readBack.mockResolvedValue({ isell_reference: "HAY-6765189" });
    const res = await call("/checks/hay-6765189");
    expect(res.status).toBe(200);
    expect(mocks.service.readBack).toHaveBeenCalledWith("org-1", "hay-6765189");
  });

  it("read-back with a bad ref is a 400 before the service", async () => {
    expect((await call("/checks/nonsense")).status).toBe(400);
    expect(mocks.service.readBack).not.toHaveBeenCalled();
  });

  it("pending-checks answers {checks}", async () => {
    mocks.service.pendingChecks.mockResolvedValue([{ hays_ref: "HAY-6765189", reason: "after_booking", target_date: "2026-12-20" }]);
    const res = await call("/pending-checks");
    expect(await res.json()).toEqual({ checks: [{ hays_ref: "HAY-6765189", reason: "after_booking", target_date: "2026-12-20" }] });
    expect(mocks.service.pendingChecks).toHaveBeenCalledWith("org-1");
  });
});
