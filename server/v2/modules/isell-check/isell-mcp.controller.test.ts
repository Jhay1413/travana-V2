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
vi.mock("../isell-settings/isell-settings.service", () => ({ isellSettingsService: mocks.settings }));
vi.mock("./isell-check.service", () => ({ isellCheckService: mocks.service }));
vi.mock("./isell-check-request.service", () => ({ isellCheckRequestService: { requestNow: vi.fn() } }));
vi.mock("../billing/billing-lock.service", () => ({ billingLockService: { getLock: vi.fn().mockResolvedValue(null) } }));
vi.mock("../integration-token/integration-token.service", async () => {
  const actual = await vi.importActual<typeof import("../integration-token/integration-token.service")>("../integration-token/integration-token.service");
  return { ...actual, integrationTokenService: { authenticate: mocks.authenticate } };
});

import routes from "./isell-check.routes";
import { ISELL_MCP_TOOL_NAMES } from "./isell-mcp.controller";
import { hay6765189, withPath } from "./isell-check.fixtures";

// The real public router and the real MCP SDK transport over HTTP, with the service mocked.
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
  mocks.authenticate.mockResolvedValue({ id: "tok-1", orgId: "org-1" });
  mocks.settings.assertOwnGrokAllowed.mockResolvedValue(undefined);
});

interface RpcBody {
  result?: { tools?: { name: string; inputSchema: Record<string, unknown> }[]; isError?: boolean; content?: { type: string; text: string }[] };
  error?: { code: number; message: string };
}

async function rpc(method: string, params?: unknown, token: string | null = TOKEN) {
  const res = await fetch(`${base}/mcp`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Accept: "application/json, text/event-stream",
      ...(token === null ? {} : { Authorization: `Bearer ${token}` }),
    },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
  });
  const text = await res.text();
  return { status: res.status, text, body: (text ? JSON.parse(text) : {}) as RpcBody };
}

const callTool = (name: string, args: unknown) => rpc("tools/call", { name, arguments: args });
const payloadOf = (r: { body: RpcBody }) => JSON.parse(r.body.result?.content?.[0].text ?? "null");

describe("MCP connector: authentication", () => {
  it("401 without a token (generic body) and the service is never reached", async () => {
    mocks.authenticate.mockRejectedValue(new AppError("Unauthorized", 401));
    const r = await rpc("tools/list", undefined, null);
    expect(r.status).toBe(401);
    expect(r.body).toEqual({ success: false, message: "Unauthorized" });
    expect(mocks.service.submit).not.toHaveBeenCalled();
  });

  it("GET and DELETE answer 405 (stateless: no stream, no session)", async () => {
    for (const method of ["GET", "DELETE"]) {
      const res = await fetch(`${base}/mcp`, { method, headers: { Authorization: `Bearer ${TOKEN}` } });
      expect(res.status).toBe(405);
      expect(res.headers.get("allow")).toBe("POST");
    }
  });
});

describe("MCP connector: the agency's own tools need its own Grok Bot to be the reader", () => {
  it("every agency tool is a tool error with the code (plan off, managed by Travana, off) and the service is never reached", async () => {
    mocks.settings.assertOwnGrokAllowed.mockRejectedValue(new AppError("Travana's own Grok Bot reads iSell for this agency", 403, true, "ISELL_MANAGED_BY_TRAVANA"));
    for (const [name, args] of [["list_pending_checks", {}], ["submit_booking_check", hay6765189()], ["submit_booking_checks_batch", { bookings: [hay6765189()] }]] as const) {
      const r = await callTool(name, args);
      expect(r.body.result?.isError, name).toBe(true);
      expect(payloadOf(r), name).toMatchObject({ status: 403, code: "ISELL_MANAGED_BY_TRAVANA" });
    }
    expect(mocks.service.pendingChecks).not.toHaveBeenCalled();
    expect(mocks.service.submit).not.toHaveBeenCalled();
    expect(mocks.service.submitBatch).not.toHaveBeenCalled();
  });
});

describe("MCP connector: tools", () => {
  it("lists exactly the three tools, each with an input schema", async () => {
    const r = await rpc("tools/list");
    expect(r.status).toBe(200);
    const tools = r.body.result?.tools ?? [];
    expect(tools.map((t) => t.name).sort()).toEqual([...ISELL_MCP_TOOL_NAMES].sort());
    for (const t of tools) expect(t.inputSchema.type).toBe("object");
    // The submit tools tell Grok not to put personal data into free text.
    const submit = ((await rpc("tools/list")).body.result as { tools: { name: string; description?: string }[] }).tools.filter((t) => t.name.startsWith("submit_"));
    for (const t of submit) expect(t.description).toContain("NEVER include names, dates of birth, email addresses or phone numbers");
    // The overview payload is described first as the normal one; the full spec 2.0 payload is still accepted.
    for (const t of submit) {
      expect(t.description).toContain("scope \"overview\"");
      expect(t.description).toContain("Overview tab");
      expect(t.description).toContain("still accepted");
      expect(t.description).toContain("deposit_date");
    }
    const batch = tools.find((t) => t.name === "submit_booking_checks_batch");
    expect(Object.keys((batch?.inputSchema.properties ?? {}) as object)).toEqual(["checked_at", "bookings"]);
  });

  it("list_pending_checks returns HAY ref, reason and target date for the token's agency", async () => {
    mocks.service.pendingChecks.mockResolvedValue([{ hays_ref: "HAY-6765189", reason: "after_booking", target_date: "2026-12-18" }]);
    const r = await callTool("list_pending_checks", {});
    expect(r.body.result?.isError).toBeFalsy();
    expect(payloadOf(r)).toEqual({ checks: [{ hays_ref: "HAY-6765189", reason: "after_booking", target_date: "2026-12-18" }] });
    expect(mocks.service.pendingChecks).toHaveBeenCalledWith("org-1");
  });

  it("submit_booking_check routes a validated, PII-free input to the service with the token's agency", async () => {
    mocks.service.submit.mockResolvedValue({ status: "created", checkId: "c1", bookingId: "b1", serverFlags: ["costings_deposit_mismatch"] });
    const r = await callTool("submit_booking_check", hay6765189());
    expect(r.body.result?.isError).toBeFalsy();
    expect(payloadOf(r)).toEqual({ isell_reference: "HAY-6765189", status: "created", check_id: "c1", flags: ["costings_deposit_mismatch"] });
    expect(r.text).not.toMatch(/Diane|Decosta|kxwitch/);
    const [orgId, tokenId, input] = mocks.service.submit.mock.calls[0];
    expect([orgId, tokenId]).toEqual(["org-1", "tok-1"]);
    expect(JSON.stringify(input)).not.toMatch(/Diane|Decosta|kxwitch|1970-01-07/);
  });

  it("submit_booking_check: a bad payload is a tool error listing the failing fields (200, not 500), service untouched", async () => {
    const r = await callTool("submit_booking_check", withPath(hay6765189(), "payments.balance_due", -5));
    expect(r.status).toBe(200);
    expect(r.body.result?.isError).toBe(true);
    const p = payloadOf(r);
    expect(p).toMatchObject({ status: 400, code: "ISELL_INVALID" });
    expect(p.errors.map((e: { path: string }) => e.path)).toContain("payments.balance_due");
    expect(mocks.service.submit).not.toHaveBeenCalled();
  });

  it("service errors (stale, unmatched) become tool errors with their code", async () => {
    mocks.service.submit.mockRejectedValue(new AppError("A newer check for this booking is already stored", 409, true, "ISELL_CHECK_STALE"));
    const r = await callTool("submit_booking_check", hay6765189());
    expect(r.status).toBe(200);
    expect(r.body.result?.isError).toBe(true);
    expect(payloadOf(r)).toMatchObject({ status: 409, code: "ISELL_CHECK_STALE" });
  });

  it("an unexpected failure is a generic tool error that leaks nothing, not a 500", async () => {
    mocks.service.pendingChecks.mockRejectedValue(new Error("connection to db-host-secret failed"));
    const spy = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const r = await callTool("list_pending_checks", {});
    spy.mockRestore();
    expect(r.status).toBe(200);
    expect(r.body.result?.isError).toBe(true);
    expect(r.text).not.toContain("db-host-secret");
  });

  it("submit_booking_checks_batch returns one status per item; a bad item does not reject the rest", async () => {
    mocks.service.submitBatch.mockImplementation(async (_o: string, _t: string, items: { ok: boolean }[]) =>
      items.map((i, n) => (i.ok ? { isell_reference: "HAY-6765189", status: "created", flags: [] } : { isell_reference: null, status: "invalid", errors: [{ path: "x", message: `bad ${n}` }] })));
    const r = await callTool("submit_booking_checks_batch", { bookings: [hay6765189(), { isell_reference: "nope" }] });
    expect(r.body.result?.isError).toBeFalsy();
    const results = payloadOf(r).results;
    expect(results.map((x: { status: string }) => x.status)).toEqual(["created", "invalid"]);
    const [orgId, tokenId, items] = mocks.service.submitBatch.mock.calls[0];
    expect([orgId, tokenId]).toEqual(["org-1", "tok-1"]);
    expect(items).toHaveLength(2);
  });

  it("submit_booking_checks_batch: an empty list is a tool error", async () => {
    const r = await callTool("submit_booking_checks_batch", { bookings: [] });
    expect(r.body.result?.isError).toBe(true);
    expect(payloadOf(r)).toMatchObject({ code: "ISELL_INVALID" });
    expect(mocks.service.submitBatch).not.toHaveBeenCalled();
  });
});
