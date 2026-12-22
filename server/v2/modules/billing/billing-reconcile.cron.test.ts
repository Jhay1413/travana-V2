import { describe, it, expect, vi, beforeEach } from "vitest";

const scheduled = vi.hoisted(() => ({ schedule: vi.fn() }));
vi.mock("node-cron", () => ({ default: { schedule: scheduled.schedule } }));
vi.mock("../sms/sms.repository", () => ({ smsRepository: { runWithAdvisoryLock: vi.fn() } }));
vi.mock("./billing-reconcile.service", () => ({ billingReconcileService: { run: vi.fn() } }));

import {
  BILLING_RECONCILE_CRON,
  BILLING_RECONCILE_LOCK_KEY,
  BILLING_RECONCILE_TIMEZONE,
  runBillingReconcile,
  shouldScheduleBillingReconcile,
  startBillingReconcileScheduler,
} from "./billing-reconcile.cron";
import { smsRepository } from "../sms/sms.repository";
import { billingReconcileService } from "./billing-reconcile.service";

const SUMMARY = { configured: true, orgsChecked: 2, orgsFailed: 0, lockChanged: 1, eventsRetried: 0, eventsFailed: 0 };

beforeEach(() => {
  vi.resetAllMocks();
  vi.spyOn(console, "error").mockImplementation(() => undefined);
});

describe("shouldScheduleBillingReconcile", () => {
  it("is off unless the flag is exactly 'true'", () => {
    expect(shouldScheduleBillingReconcile({})).toBe(false);
    expect(shouldScheduleBillingReconcile({ BILLING_RECONCILE_CRON_ENABLED: "" })).toBe(false);
    expect(shouldScheduleBillingReconcile({ BILLING_RECONCILE_CRON_ENABLED: "1" })).toBe(false);
    expect(shouldScheduleBillingReconcile({ BILLING_RECONCILE_CRON_ENABLED: "TRUE" })).toBe(false);
    expect(shouldScheduleBillingReconcile({ BILLING_RECONCILE_CRON_ENABLED: "true" })).toBe(true);
  });
});

describe("startBillingReconcileScheduler", () => {
  it("schedules nothing while the flag is off", () => {
    const log = vi.fn();
    expect(startBillingReconcileScheduler({}, log)).toBe(false);
    expect(scheduled.schedule).not.toHaveBeenCalled();
    expect(log).toHaveBeenCalledWith(expect.stringContaining("not scheduled"));
  });

  it("schedules once, 02:15 Europe/London, when the flag is on", () => {
    expect(BILLING_RECONCILE_CRON).toBe("15 2 * * *");
    expect(startBillingReconcileScheduler({ BILLING_RECONCILE_CRON_ENABLED: "true" }, vi.fn())).toBe(true);
    expect(scheduled.schedule).toHaveBeenCalledTimes(1);
    expect(scheduled.schedule).toHaveBeenCalledWith(BILLING_RECONCILE_CRON, expect.any(Function), { timezone: BILLING_RECONCILE_TIMEZONE });
    expect(BILLING_RECONCILE_TIMEZONE).toBe("Europe/London");
    // a second start in the same process does not schedule it twice
    expect(startBillingReconcileScheduler({ BILLING_RECONCILE_CRON_ENABLED: "true" }, vi.fn())).toBe(true);
    expect(scheduled.schedule).toHaveBeenCalledTimes(1);
  });
});

describe("runBillingReconcile", () => {
  it("runs the reconcile under the advisory lock and returns its summary", async () => {
    vi.mocked(smsRepository.runWithAdvisoryLock).mockImplementation(async (_key, work) => ({ acquired: true as const, result: await work({ isHeld: () => true }) }));
    vi.mocked(billingReconcileService.run).mockResolvedValue(SUMMARY);
    const now = new Date("2026-12-18T02:15:00Z");
    expect(await runBillingReconcile(now)).toEqual({ lockAcquired: true, summary: SUMMARY });
    expect(smsRepository.runWithAdvisoryLock).toHaveBeenCalledWith(BILLING_RECONCILE_LOCK_KEY, expect.any(Function));
    expect(billingReconcileService.run).toHaveBeenCalledWith(now);
  });

  it("does nothing when another instance holds the lock", async () => {
    vi.mocked(smsRepository.runWithAdvisoryLock).mockResolvedValue({ acquired: false });
    expect(await runBillingReconcile()).toEqual({ lockAcquired: false, summary: null });
    expect(billingReconcileService.run).not.toHaveBeenCalled();
  });

  it("never throws, even when the lock itself fails", async () => {
    vi.mocked(smsRepository.runWithAdvisoryLock).mockRejectedValue(new Error("pool gone"));
    await expect(runBillingReconcile()).resolves.toEqual({ lockAcquired: true, summary: null });
  });
});
