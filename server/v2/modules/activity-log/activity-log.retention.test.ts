import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("../sms/sms.repository", () => ({ smsRepository: { runWithAdvisoryLock: vi.fn() } }));
vi.mock("./activity-log.service", () => ({ activityLogService: { purgeOlderThan: vi.fn() } }));

import { ACTIVITY_LOG_PURGE_CRON, ACTIVITY_LOG_PURGE_LOCK_KEY, ACTIVITY_LOG_RETENTION_DAYS, runActivityLogPurge } from "./activity-log.retention";
import { smsRepository } from "../sms/sms.repository";
import { activityLogService } from "./activity-log.service";
import { DEPARTURE_SWEEP_LOCK_KEY } from "../sms/sms.cron";
import { AUTO_MESSAGE_SWEEP_LOCK_KEY } from "../auto-messages/scheduled/scheduled-messages.schedule";
import { QUIET_HOURS_RELEASE_LOCK_KEY } from "../auto-messages/quiet-hours/quiet-hours.release";

beforeEach(() => vi.resetAllMocks());

describe("activity log retention", () => {
  it("keeps one week, as one named constant", () => {
    expect(ACTIVITY_LOG_RETENTION_DAYS).toBe(7);
  });
  it("uses an advisory lock key no other job uses", () => {
    expect(new Set([ACTIVITY_LOG_PURGE_LOCK_KEY, DEPARTURE_SWEEP_LOCK_KEY, AUTO_MESSAGE_SWEEP_LOCK_KEY, QUIET_HOURS_RELEASE_LOCK_KEY]).size).toBe(4);
    expect(ACTIVITY_LOG_PURGE_LOCK_KEY).toBe(7_319_045);
  });
  it("runs daily", () => {
    expect(ACTIVITY_LOG_PURGE_CRON).toBe("30 3 * * *");
  });
  it("purges under the lock and reports how many rows went", async () => {
    vi.mocked(smsRepository.runWithAdvisoryLock).mockImplementation(async (_key, work) => ({ acquired: true as const, result: await work({ isHeld: () => true }) }));
    vi.mocked(activityLogService.purgeOlderThan).mockResolvedValue(12);
    const now = new Date("2026-12-15T03:30:00Z");
    expect(await runActivityLogPurge(now)).toEqual({ deleted: 12, lockAcquired: true });
    expect(smsRepository.runWithAdvisoryLock).toHaveBeenCalledWith(ACTIVITY_LOG_PURGE_LOCK_KEY, expect.any(Function));
    expect(activityLogService.purgeOlderThan).toHaveBeenCalledWith(now);
  });
  it("does nothing when another server instance holds the lock", async () => {
    vi.mocked(smsRepository.runWithAdvisoryLock).mockResolvedValue({ acquired: false });
    expect(await runActivityLogPurge()).toEqual({ deleted: 0, lockAcquired: false });
    expect(activityLogService.purgeOlderThan).not.toHaveBeenCalled();
  });
  it("never throws", async () => {
    vi.mocked(smsRepository.runWithAdvisoryLock).mockRejectedValue(new Error("db down"));
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    await expect(runActivityLogPurge()).resolves.toMatchObject({ deleted: 0 });
    spy.mockRestore();
  });
});
