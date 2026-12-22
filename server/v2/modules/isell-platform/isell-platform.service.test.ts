import { beforeEach, describe, expect, it, vi } from "vitest";
import { AppError } from "../../utils/error-handler";

const mocks = vi.hoisted(() => ({
  requests: { listPlatformOpen: vi.fn(), findJobById: vi.fn(), expireOpenById: vi.fn() },
  checks: { countReceivedOnDay: vi.fn() },
  check: { submit: vi.fn() },
  settings: { platformReadiness: vi.fn(), pause: vi.fn(), findOrgByVaultLabel: vi.fn() },
  settingsRepo: { findByOrg: vi.fn(), findOrgName: vi.fn() },
  lock: vi.fn(),
}));
vi.mock("../isell-check/isell-check-request.repository", () => ({ isellCheckRequestRepository: mocks.requests }));
vi.mock("../isell-check/isell-check.repository", () => ({ isellCheckRepository: mocks.checks }));
vi.mock("../isell-check/isell-check.service", () => ({ isellCheckService: mocks.check }));
vi.mock("../isell-settings/isell-settings.service", () => ({ isellSettingsService: mocks.settings }));
vi.mock("../isell-settings/isell-settings.repository", () => ({ isellSettingsRepository: mocks.settingsRepo }));
vi.mock("../billing/billing-lock.service", () => ({ billingLockService: { getLock: mocks.lock } }));

import { hay6765189, withPath } from "../isell-check/isell-check.fixtures";
import { isellPlatformService } from "./isell-platform.service";

const TOKEN = { id: "ptok-1" };
const NOW = new Date("2026-12-18T10:00:00Z");
const JOB_A = "11111111-1111-4111-8111-111111111111";
const JOB_B = "22222222-2222-4222-8222-222222222222";
const openJob = (over: Record<string, unknown> = {}) => ({ id: JOB_A, orgId: "org-A", bookingId: "b1", haysRef: "HAY-6765189", fulfilledAt: null, expiredAt: null, ...over });

beforeEach(() => {
  vi.resetAllMocks();
  vi.spyOn(console, "error").mockImplementation(() => undefined);
  mocks.requests.findJobById.mockResolvedValue(openJob());
  mocks.settings.platformReadiness.mockResolvedValue("ready");
  mocks.lock.mockResolvedValue(null);
  mocks.check.submit.mockResolvedValue({ status: "created", checkId: "c1", bookingId: "b1", serverFlags: [] });
  mocks.settings.pause.mockResolvedValue(undefined);
  mocks.requests.expireOpenById.mockResolvedValue(true);
  mocks.checks.countReceivedOnDay.mockResolvedValue(new Map());
  mocks.settingsRepo.findByOrg.mockResolvedValue({ vaultLabel: "iSell - Acme" });
  mocks.settingsRepo.findOrgName.mockResolvedValue({ name: "Acme Travel" });
});

describe("listJobs", () => {
  it("reads the platform-ready requests, applies the daily caps from today's stored checks and returns grouped jobs", async () => {
    mocks.requests.listPlatformOpen.mockResolvedValue([
      { id: JOB_A, orgId: "org-A", orgName: "Acme Travel", vaultLabel: "iSell - Acme", dailyCap: 1, haysRef: "HAY-6765189", reason: "manual", targetDate: "2026-12-18", firstRequestedOn: "2026-12-18" },
      { id: JOB_B, orgId: "org-A", orgName: "Acme Travel", vaultLabel: "iSell - Acme", dailyCap: 1, haysRef: "HAY-6740030", reason: "manual", targetDate: "2026-12-18", firstRequestedOn: "2026-12-18" },
    ]);
    mocks.checks.countReceivedOnDay.mockResolvedValue(new Map());
    const out = await isellPlatformService.listJobs(NOW);
    expect(mocks.requests.listPlatformOpen).toHaveBeenCalledWith("2026-12-18", expect.any(Number), 200);
    expect(mocks.checks.countReceivedOnDay).toHaveBeenCalledWith(["org-A"], "2026-12-18");
    expect(out.total).toBe(1);
    expect(out.agencies[0].agency).toEqual({ name: "Acme Travel", vault_label: "iSell - Acme" });
  });

  it("an agency already at its cap today is not listed", async () => {
    mocks.requests.listPlatformOpen.mockResolvedValue([{ id: JOB_A, orgId: "org-A", orgName: "Acme", vaultLabel: "v", dailyCap: 200, haysRef: "HAY-6765189", reason: "manual", targetDate: "2026-12-18", firstRequestedOn: "2026-12-18" }]);
    mocks.checks.countReceivedOnDay.mockResolvedValue(new Map([["org-A", 200]]));
    expect(await isellPlatformService.listJobs(NOW)).toEqual({ total: 0, agencies: [] });
  });
});

describe("submitChecks: job id -> agency, HAY must match", () => {
  it("derives the agency from the JOB, never from the payload, and runs the normal pipeline with the platform token id", async () => {
    const out = await isellPlatformService.submitChecks(TOKEN, [{ job_id: JOB_A, booking: hay6765189() }], NOW);
    expect(mocks.requests.findJobById).toHaveBeenCalledWith(JOB_A);
    expect(mocks.check.submit).toHaveBeenCalledWith("org-A", "ptok-1", expect.objectContaining({ haysRef: "HAY-6765189" }));
    expect(out).toEqual([{ job_id: JOB_A, isell_reference: "HAY-6765189", status: "created", flags: [] }]);
  });

  it("a HAY reference that is not the job's is rejected as hay_mismatch and nothing is stored", async () => {
    const out = await isellPlatformService.submitChecks(TOKEN, [{ job_id: JOB_A, booking: withPath(hay6765189(), "isell_reference", "HAY-6740030") }], NOW);
    expect(out[0]).toMatchObject({ job_id: JOB_A, isell_reference: "HAY-6740030", status: "hay_mismatch" });
    expect(mocks.check.submit).not.toHaveBeenCalled();
  });

  it("an unknown or malformed job id is unknown_job (the lookup never sees a malformed id)", async () => {
    mocks.requests.findJobById.mockResolvedValue(null);
    const out = await isellPlatformService.submitChecks(TOKEN, [{ job_id: JOB_B, booking: hay6765189() }, { job_id: "not-a-uuid", booking: hay6765189() }], NOW);
    expect(out.map((r) => r.status)).toEqual(["unknown_job", "unknown_job"]);
    expect(mocks.requests.findJobById).toHaveBeenCalledTimes(1);
    expect(mocks.check.submit).not.toHaveBeenCalled();
  });

  it("a fulfilled or given-up job is job_closed", async () => {
    mocks.requests.findJobById.mockResolvedValueOnce(openJob({ fulfilledAt: new Date() })).mockResolvedValueOnce(openJob({ expiredAt: new Date() }));
    const out = await isellPlatformService.submitChecks(TOKEN, [{ job_id: JOB_A, booking: hay6765189() }, { job_id: JOB_A, booking: hay6765189() }], NOW);
    expect(out.map((r) => r.status)).toEqual(["job_closed", "job_closed"]);
    expect(mocks.check.submit).not.toHaveBeenCalled();
  });

  it("the daily cap holds for writes too: an agency that already had its cap of checks today is agency_not_ready (daily_cap)", async () => {
    mocks.settingsRepo.findByOrg.mockResolvedValue({ vaultLabel: "iSell - Acme", dailyCap: 3 });
    mocks.checks.countReceivedOnDay.mockResolvedValue(new Map([["org-A", 3]]));
    const out = await isellPlatformService.submitChecks(TOKEN, [{ job_id: JOB_A, booking: hay6765189() }], NOW);
    expect(out[0]).toMatchObject({ status: "agency_not_ready", reason: "daily_cap" });
    expect(mocks.checks.countReceivedOnDay).toHaveBeenCalledWith(["org-A"], "2026-12-18");
    expect(mocks.check.submit).not.toHaveBeenCalled();
    mocks.checks.countReceivedOnDay.mockResolvedValue(new Map([["org-A", 2]]));
    expect((await isellPlatformService.submitChecks(TOKEN, [{ job_id: JOB_A, booking: hay6765189() }], NOW))[0].status).toBe("created");
  });

  it.each(["not_platform", "not_connected", "paused", "plan_disabled", "suspended"])("an agency that is %s is agency_not_ready", async (readiness) => {
    mocks.settings.platformReadiness.mockResolvedValue(readiness);
    const out = await isellPlatformService.submitChecks(TOKEN, [{ job_id: JOB_A, booking: hay6765189() }], NOW);
    expect(out[0]).toMatchObject({ status: "agency_not_ready", reason: readiness });
    expect(mocks.check.submit).not.toHaveBeenCalled();
  });

  it("a billing-locked agency is agency_not_ready too", async () => {
    mocks.lock.mockResolvedValue({ status: "past_due", pausedUntil: null });
    const out = await isellPlatformService.submitChecks(TOKEN, [{ job_id: JOB_A, booking: hay6765189() }], NOW);
    expect(out[0]).toMatchObject({ status: "agency_not_ready", reason: "billing_locked" });
  });

  it("an invalid payload is invalid with its field errors; the service never stores it", async () => {
    const out = await isellPlatformService.submitChecks(TOKEN, [{ job_id: JOB_A, booking: withPath(hay6765189(), "payments.deposit_paid", "lots") }], NOW);
    expect(out[0].status).toBe("invalid");
    expect(out[0].errors?.length).toBeGreaterThan(0);
    expect(mocks.check.submit).not.toHaveBeenCalled();
  });

  it.each([
    ["ISELL_CHECK_STALE", "stale"],
    ["ISELL_BOOKING_NOT_FOUND", "unmatched"],
    ["ISELL_BOOKING_AMBIGUOUS", "ambiguous"],
  ])("the pipeline's %s becomes the per-job status %s", async (code, status) => {
    mocks.check.submit.mockRejectedValue(new AppError("x", 409, true, code));
    const out = await isellPlatformService.submitChecks(TOKEN, [{ job_id: JOB_A, booking: hay6765189() }], NOW);
    expect(out[0].status).toBe(status);
  });

  it("an unexpected failure is one 'error' status and never leaks its message; the next job still runs", async () => {
    mocks.check.submit.mockRejectedValueOnce(new Error("db password=secret")).mockResolvedValueOnce({ status: "updated", checkId: "c2", bookingId: "b1", serverFlags: ["paid_less_than_recorded"] });
    const out = await isellPlatformService.submitChecks(TOKEN, [{ job_id: JOB_A, booking: hay6765189() }, { job_id: JOB_A, booking: hay6765189() }], NOW);
    expect(out.map((r) => r.status)).toEqual(["error", "updated"]);
    expect(JSON.stringify(out)).not.toContain("secret");
  });

  it("refuses an empty call and more than 200 checks", async () => {
    await expect(isellPlatformService.submitChecks(TOKEN, [], NOW)).rejects.toMatchObject({ statusCode: 400 });
    const many = Array.from({ length: 201 }, () => ({ job_id: JOB_A, booking: {} }));
    await expect(isellPlatformService.submitChecks(TOKEN, many, NOW)).rejects.toMatchObject({ statusCode: 400 });
  });
});

describe("reportProblem: pause the agency and tell its owner", () => {
  it("by job id: pauses the job's agency with the reason, as the bot", async () => {
    const out = await isellPlatformService.reportProblem(TOKEN, { job_id: JOB_A, problem: "needs_mfa" }, NOW);
    expect(mocks.settings.pause).toHaveBeenCalledWith("org-A", "needs_mfa", { kind: "bot", tokenId: "ptok-1" }, NOW, { problem: "needs_mfa" });
    expect(out).toEqual({ status: "paused", agency: { name: "Acme Travel", vault_label: "iSell - Acme" }, reason: "needs_mfa", job_closed: false });
    expect(mocks.requests.expireOpenById).not.toHaveBeenCalled();
  });

  it("by vault label", async () => {
    mocks.settings.findOrgByVaultLabel.mockResolvedValue("org-A");
    await isellPlatformService.reportProblem(TOKEN, { vault_label: "iSell - Acme", problem: "captcha" }, NOW);
    expect(mocks.settings.findOrgByVaultLabel).toHaveBeenCalledWith("iSell - Acme");
    expect(mocks.settings.pause).toHaveBeenCalledWith("org-A", "captcha", expect.anything(), NOW, expect.anything());
  });

  it("wrong_agency pauses as a bad login AND gives up on the job", async () => {
    const out = await isellPlatformService.reportProblem(TOKEN, { job_id: JOB_A, problem: "wrong_agency" }, NOW);
    expect(mocks.settings.pause).toHaveBeenCalledWith("org-A", "bad_login", expect.anything(), NOW, { problem: "wrong_agency" });
    expect(mocks.requests.expireOpenById).toHaveBeenCalledWith(JOB_A);
    expect(out).toMatchObject({ reason: "wrong_agency", job_closed: true });
  });

  it("a job that is not given up when the pause itself fails (nothing half done)", async () => {
    mocks.settings.pause.mockRejectedValue(new AppError("not connected", 409));
    await expect(isellPlatformService.reportProblem(TOKEN, { job_id: JOB_A, problem: "wrong_agency" }, NOW)).rejects.toMatchObject({ statusCode: 409 });
    expect(mocks.requests.expireOpenById).not.toHaveBeenCalled();
  });

  it("needs exactly one of job_id and vault_label; an unknown one is a 404", async () => {
    await expect(isellPlatformService.reportProblem(TOKEN, { problem: "captcha" }, NOW)).rejects.toMatchObject({ statusCode: 400 });
    await expect(isellPlatformService.reportProblem(TOKEN, { job_id: JOB_A, vault_label: "x", problem: "captcha" }, NOW)).rejects.toMatchObject({ statusCode: 400 });
    mocks.requests.findJobById.mockResolvedValue(null);
    await expect(isellPlatformService.reportProblem(TOKEN, { job_id: JOB_A, problem: "captcha" }, NOW)).rejects.toMatchObject({ statusCode: 404 });
    mocks.settings.findOrgByVaultLabel.mockResolvedValue(null);
    await expect(isellPlatformService.reportProblem(TOKEN, { vault_label: "nope", problem: "captcha" }, NOW)).rejects.toMatchObject({ statusCode: 404 });
    expect(mocks.settings.pause).not.toHaveBeenCalled();
  });
});
