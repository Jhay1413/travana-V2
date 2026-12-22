import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  lock: vi.fn(),
  wake: vi.fn(),
  schedule: vi.fn(),
}));
vi.mock("../sms/sms.repository", () => ({ smsRepository: { runWithAdvisoryLock: mocks.lock } }));
vi.mock("../grok-routine/grok-routine-platform.service", () => ({ grokRoutinePlatformService: { wakeIfWaiting: mocks.wake } }));
vi.mock("node-cron", () => ({ default: { schedule: mocks.schedule } }));

import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  ISELL_PLATFORM_WAKE_CRON,
  ISELL_PLATFORM_WAKE_ENV_VAR,
  ISELL_PLATFORM_WAKE_LOCK_KEY,
  isPlatformWakeEnabled,
  runPlatformWakeSweep,
  startIsellPlatformWakeScheduler,
} from "./isell-check.platform-wake";
import { ISELL_CHECK_DISPATCH_LOCK_KEY } from "./isell-check.cron";
import { ISELL_CHECK_PURGE_LOCK_KEY } from "./isell-check.retention";

const NOW = new Date("2026-12-18T10:00:00Z");

beforeEach(() => {
  vi.resetAllMocks();
  mocks.lock.mockImplementation(async (_key: number, work: () => Promise<void>) => ({ acquired: true, result: await work() }));
  mocks.wake.mockResolvedValue("sent");
});

describe("the flag", () => {
  it("on by default in production, off elsewhere, and either way the variable says the last word", () => {
    expect(isPlatformWakeEnabled({ NODE_ENV: "production" })).toBe(true);
    expect(isPlatformWakeEnabled({ NODE_ENV: "development" })).toBe(false);
    expect(isPlatformWakeEnabled({})).toBe(false);
    expect(isPlatformWakeEnabled({ NODE_ENV: "production", [ISELL_PLATFORM_WAKE_ENV_VAR]: "false" })).toBe(false);
    expect(isPlatformWakeEnabled({ NODE_ENV: "development", [ISELL_PLATFORM_WAKE_ENV_VAR]: "true" })).toBe(true);
    expect(isPlatformWakeEnabled({ NODE_ENV: "production", [ISELL_PLATFORM_WAKE_ENV_VAR]: "yes" })).toBe(true);
  });

  it("is not gated by the daily-run flag, and the e2e safety guard refuses a server that has it set", () => {
    expect(ISELL_PLATFORM_WAKE_ENV_VAR).not.toBe("ISELL_CHECK_CRON_ENABLED");
    const guard = readFileSync(join(__dirname, "../../../../e2e/helpers/safety-guard.ts"), "utf8");
    expect(guard).toContain(`"${ISELL_PLATFORM_WAKE_ENV_VAR}"`);
  });
});

describe("the lock", () => {
  it("is its own key, unlike the other iSell jobs and the sms, message, activity and billing jobs", () => {
    expect([ISELL_CHECK_DISPATCH_LOCK_KEY, ISELL_CHECK_PURGE_LOCK_KEY, 7_319_042, 7_319_043, 7_319_044, 7_319_045, 7_319_050]).not.toContain(ISELL_PLATFORM_WAKE_LOCK_KEY);
  });
});

describe("runPlatformWakeSweep", () => {
  it("wakes the platform bot under the lock and reports what happened", async () => {
    const sender = vi.fn();
    const out = await runPlatformWakeSweep(NOW, sender);
    expect(mocks.lock).toHaveBeenCalledWith(ISELL_PLATFORM_WAKE_LOCK_KEY, expect.any(Function));
    expect(mocks.wake).toHaveBeenCalledWith(sender, NOW);
    expect(out).toEqual({ lockAcquired: true, result: "sent" });
  });

  it("another server holding the lock means this one does nothing", async () => {
    mocks.lock.mockResolvedValue({ acquired: false });
    expect(await runPlatformWakeSweep(NOW)).toEqual({ lockAcquired: false, result: "idle" });
    expect(mocks.wake).not.toHaveBeenCalled();
  });

  it("never throws", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    mocks.lock.mockRejectedValue(new Error("db down"));
    expect(await runPlatformWakeSweep(NOW)).toEqual({ lockAcquired: true, result: "failed" });
  });
});

describe("startIsellPlatformWakeScheduler", () => {
  it("schedules a run every 2 minutes when enabled and says so; does nothing when off", () => {
    const log = vi.fn();
    expect(startIsellPlatformWakeScheduler({ NODE_ENV: "production" }, log)).toBe(true);
    expect(mocks.schedule).toHaveBeenCalledWith(ISELL_PLATFORM_WAKE_CRON, expect.any(Function));
    expect(ISELL_PLATFORM_WAKE_CRON).toBe("*/2 * * * *");
    expect(log).toHaveBeenCalledWith(expect.stringContaining("ON"));
    mocks.schedule.mockClear();
    expect(startIsellPlatformWakeScheduler({}, log)).toBe(false);
    expect(mocks.schedule).not.toHaveBeenCalled();
  });
});
