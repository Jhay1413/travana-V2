import { beforeEach, describe, expect, it, vi } from "vitest";
import express from "express";
import type { AddressInfo } from "node:net";
import type { Server } from "node:http";
import { errorHandler } from "../../middlewares/error.middleware";

const mocks = vi.hoisted(() => ({
  agency: { submit: vi.fn(), submitBatch: vi.fn(), readBack: vi.fn(), pendingChecks: vi.fn(), forBooking: vi.fn() },
  platform: { listJobs: vi.fn(), submitChecks: vi.fn(), reportProblem: vi.fn() },
  authenticate: vi.fn(),
  settings: { assertOwnGrokAllowed: vi.fn() },
}));
vi.mock("../isell-settings/isell-settings.service", () => ({ isellSettingsService: mocks.settings }));
vi.mock("../isell-check/isell-check.service", () => ({ isellCheckService: mocks.agency }));
vi.mock("../isell-check/isell-check-request.service", () => ({ isellCheckRequestService: { requestNow: vi.fn() } }));
vi.mock("./isell-platform.service", () => ({ isellPlatformService: mocks.platform }));
vi.mock("../billing/billing-lock.service", () => ({ billingLockService: { getLock: vi.fn().mockResolvedValue(null) } }));
vi.mock("../integration-token/integration-token.service", async () => {
  const actual = await vi.importActual<typeof import("../integration-token/integration-token.service")>("../integration-token/integration-token.service");
  return { ...actual, integrationTokenService: { authenticate: mocks.authenticate } };
});

import routes from "../isell-check/isell-check.routes";
import { ISELL_MCP_TOOL_NAMES } from "../isell-check/isell-mcp.controller";
import { hay6765189 } from "../isell-check/isell-check.fixtures";
import { ISELL_PLATFORM_MCP_TOOL_NAMES } from "./isell-platform.mcp";

const TOKEN = `trv_ab12cd34_${"0".repeat(64)}`;
const JOB = "11111111-1111-4111-8111-111111111111";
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

const PLATFORM = { id: "ptok-1", orgId: null, kind: "isell_platform" };
const AGENCY = { id: "tok-1", orgId: "org-1", kind: "isell_check" };

beforeEach(async () => {
  vi.resetAllMocks();
  if (server) await new Promise<void>((r) => server.close(() => r()));
  await start();
  mocks.authenticate.mockResolvedValue(PLATFORM);
});

interface RpcBody {
  result?: { tools?: { name: string; description?: string }[]; isError?: boolean; content?: { type: string; text: string }[] };
  error?: { code: number; message: string };
}

async function rpc(method: string, params?: unknown) {
  const res = await fetch(`${base}/mcp`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Accept: "application/json, text/event-stream", Authorization: `Bearer ${TOKEN}` },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
  });
  const text = await res.text();
  return { status: res.status, text, body: (text ? JSON.parse(text) : {}) as RpcBody };
}
const callTool = (name: string, args: unknown) => rpc("tools/call", { name, arguments: args });
const payloadOf = (r: { body: RpcBody }) => JSON.parse(r.body.result?.content?.[0].text ?? "null");

describe("tools depend on the kind of token", () => {
  it("the platform token sees exactly the three platform tools and no agency tool", async () => {
    const r = await rpc("tools/list");
    expect((r.body.result?.tools ?? []).map((t) => t.name).sort()).toEqual([...ISELL_PLATFORM_MCP_TOOL_NAMES].sort());
  });

  it("an agency token sees exactly the three agency tools and no platform tool", async () => {
    mocks.authenticate.mockResolvedValue(AGENCY);
    const r = await rpc("tools/list");
    expect((r.body.result?.tools ?? []).map((t) => t.name).sort()).toEqual([...ISELL_MCP_TOOL_NAMES].sort());
  });

  it("an agency token cannot call a platform tool: it does not exist for it, and the platform service is never reached", async () => {
    mocks.authenticate.mockResolvedValue(AGENCY);
    for (const [name, args] of [["list_platform_jobs", {}], ["submit_platform_checks", { checks: [{ job_id: JOB, booking: hay6765189() }] }], ["report_agency_problem", { job_id: JOB, problem: "captcha" }]] as const) {
      const r = await callTool(name, args);
      expect(r.body.result?.isError === true || r.body.error !== undefined, name).toBe(true);
    }
    expect(mocks.platform.listJobs).not.toHaveBeenCalled();
    expect(mocks.platform.submitChecks).not.toHaveBeenCalled();
    expect(mocks.platform.reportProblem).not.toHaveBeenCalled();
  });

  it("the platform token cannot call an agency tool, and the agency service is never reached", async () => {
    for (const [name, args] of [["list_pending_checks", {}], ["submit_booking_check", hay6765189()], ["submit_booking_checks_batch", { bookings: [hay6765189()] }]] as const) {
      const r = await callTool(name, args);
      expect(r.body.result?.isError === true || r.body.error !== undefined, name).toBe(true);
    }
    expect(mocks.agency.pendingChecks).not.toHaveBeenCalled();
    expect(mocks.agency.submit).not.toHaveBeenCalled();
    expect(mocks.agency.submitBatch).not.toHaveBeenCalled();
  });

  it("the platform token is refused by the agency REST endpoints with the generic 401", async () => {
    for (const [method, path] of [["GET", "/pending-checks"], ["GET", "/checks/HAY-6765189"]] as const) {
      const res = await fetch(`${base}${path}`, { method, headers: { Authorization: `Bearer ${TOKEN}` } });
      expect(res.status, path).toBe(401);
      expect(await res.json()).toEqual({ success: false, message: "Unauthorized" });
    }
    const post = await fetch(`${base}/checks`, { method: "POST", headers: { Authorization: `Bearer ${TOKEN}`, "Content-Type": "application/json" }, body: JSON.stringify(hay6765189()) });
    expect(post.status).toBe(401);
    expect(mocks.agency.submit).not.toHaveBeenCalled();
  });
});

describe("platform tools", () => {
  it("list_platform_jobs returns the grouped jobs and nothing else", async () => {
    const jobs = { total: 1, agencies: [{ agency: { name: "Acme", vault_label: "iSell - Acme" }, jobs: [{ job_id: JOB, hays_ref: "HAY-6765189", reason: "manual", target_date: "2026-12-18" }] }] };
    mocks.platform.listJobs.mockResolvedValue(jobs);
    const r = await callTool("list_platform_jobs", {});
    expect(payloadOf(r)).toEqual(jobs);
  });

  it("submit_platform_checks hands the platform token id (never an agency) and the jobs to the service", async () => {
    mocks.platform.submitChecks.mockResolvedValue([{ job_id: JOB, isell_reference: "HAY-6765189", status: "created", flags: [] }]);
    const r = await callTool("submit_platform_checks", { checks: [{ job_id: JOB, booking: hay6765189() }] });
    expect(payloadOf(r)).toEqual({ results: [{ job_id: JOB, isell_reference: "HAY-6765189", status: "created", flags: [] }] });
    expect(mocks.platform.submitChecks.mock.calls[0][0]).toEqual({ id: "ptok-1" });
    expect(mocks.platform.submitChecks.mock.calls[0][1]).toHaveLength(1);
  });

  it("submit_platform_checks: more than 200 checks is a tool error and the service is not reached", async () => {
    const checks = Array.from({ length: 201 }, () => ({ job_id: JOB, booking: {} }));
    const r = await callTool("submit_platform_checks", { checks });
    expect(r.body.result?.isError).toBe(true);
    expect(mocks.platform.submitChecks).not.toHaveBeenCalled();
  });

  it("report_agency_problem accepts the four problems and rejects anything else", async () => {
    mocks.platform.reportProblem.mockResolvedValue({ status: "paused", agency: { name: "Acme", vault_label: "iSell - Acme" }, reason: "needs_mfa", job_closed: false });
    const ok = await callTool("report_agency_problem", { job_id: JOB, problem: "needs_mfa" });
    expect(ok.body.result?.isError).toBeFalsy();
    expect(mocks.platform.reportProblem).toHaveBeenCalledWith({ id: "ptok-1" }, { job_id: JOB, problem: "needs_mfa" });
    const bad = await callTool("report_agency_problem", { job_id: JOB, problem: "password_is_hunter2" });
    expect(bad.body.result?.isError === true || bad.body.error !== undefined).toBe(true);
    expect(mocks.platform.reportProblem).toHaveBeenCalledTimes(1);
  });

  it("the tool descriptions forbid passwords and personal data", async () => {
    const tools = (await rpc("tools/list")).body.result?.tools ?? [];
    const submit = tools.find((t) => t.name === "submit_platform_checks");
    expect(submit?.description).toContain("NEVER include names, dates of birth, email addresses or phone numbers");
  });

  it("the submit tool describes the overview payload first and still accepts the full one", async () => {
    const tools = (await rpc("tools/list")).body.result?.tools ?? [];
    const description = tools.find((t) => t.name === "submit_platform_checks")?.description ?? "";
    expect(description).toContain("scope \"overview\"");
    expect(description).toContain("Overview tab");
    expect(description.indexOf("overview")).toBeLessThan(description.indexOf("spec 2.0"));
    expect(description).toContain("still accepted");
    expect(description).toContain("deposit_date");
  });
});
