import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("node-cron", () => ({ default: { schedule: vi.fn() } }));
vi.mock("../sms/sms.repository", () => ({ smsRepository: { runWithAdvisoryLock: vi.fn() } }));
vi.mock("./usage-alert.service", () => ({ usageAlertService: { run: vi.fn() } }));

import cron from "node-cron";
import { smsRepository } from "../sms/sms.repository";
import { usageAlertService } from "./usage-alert.service";
import { runUsageAlerts, startUsageAlertScheduler, USAGE_ALERT_LOCK_KEY } from "./usage-alert.cron";

beforeEach(() => vi.resetAllMocks());

describe("usage alert scheduler", () => {
  it.each([undefined, "", "TRUE", "1", "false"])("is not started when the flag is %j", (value) => {
    const log = vi.fn();
    expect(startUsageAlertScheduler({ USAGE_ALERTS_CRON_ENABLED: value }, log)).toBe(false);
    expect(cron.schedule).not.toHaveBeenCalled();
    expect(log).toHaveBeenCalledWith(expect.stringContaining("OFF"));
  });

  it("schedules hourly at :05 UK time, once, when the flag is \"true\"", () => {
    const log = vi.fn();
    expect(startUsageAlertScheduler({ USAGE_ALERTS_CRON_ENABLED: "true" }, log)).toBe(true);
    expect(startUsageAlertScheduler({ USAGE_ALERTS_CRON_ENABLED: "true" }, log)).toBe(true);
    expect(cron.schedule).toHaveBeenCalledTimes(1);
    expect(cron.schedule).toHaveBeenCalledWith("5 * * * *", expect.any(Function), { timezone: "Europe/London" });
  });

  it("does nothing when another instance holds the lock, and never throws", async () => {
    vi.mocked(smsRepository.runWithAdvisoryLock).mockResolvedValueOnce({ acquired: false });
    await expect(runUsageAlerts()).resolves.toEqual({ lockAcquired: false, summary: null });
    expect(smsRepository.runWithAdvisoryLock).toHaveBeenCalledWith(USAGE_ALERT_LOCK_KEY, expect.any(Function));
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    vi.mocked(smsRepository.runWithAdvisoryLock).mockRejectedValueOnce(new Error("db down"));
    await expect(runUsageAlerts()).resolves.toEqual({ lockAcquired: false, summary: null });
  });

  it("says the lock was held when the run itself fails", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    vi.mocked(smsRepository.runWithAdvisoryLock).mockImplementation(async (_key, work) => ({ acquired: true as const, result: await work({ isHeld: () => true }) }));
    vi.mocked(usageAlertService.run).mockRejectedValue(new Error("boom"));
    await expect(runUsageAlerts()).resolves.toEqual({ lockAcquired: true, summary: null });
  });
});
