import { beforeEach, describe, expect, it, vi } from "vitest";

const schedule = vi.hoisted(() => vi.fn());
vi.mock("node-cron", () => ({ default: { schedule } }));
vi.mock("../../sms/sms.repository", () => ({ smsRepository: { runWithAdvisoryLock: vi.fn() } }));
vi.mock("./scheduled-messages.service", () => ({ runScheduledSweep: vi.fn(), upcomingFor: vi.fn() }));
vi.mock("./scheduled-messages-readiness.service", () => ({ checkDetailsReady: vi.fn(), resolveSendPlan: vi.fn() }));

import { smsRepository } from "../../sms/sms.repository";
import { runScheduledSweep } from "./scheduled-messages.service";
import { runScheduledMessageSweep, startScheduledMessageScheduler } from "./scheduled-messages.cron";
import { AUTO_MESSAGE_SWEEP_LOCK_KEY } from "./scheduled-messages.schedule";
import { emptySummary } from "./scheduled-messages.types";

const PROD = { NODE_ENV: "production" };

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(smsRepository.runWithAdvisoryLock).mockImplementation((async (_k: number, work: (l: { isHeld(): boolean }) => Promise<unknown>) => ({ acquired: true, result: await work({ isHeld: () => true }) })) as never);
  vi.mocked(runScheduledSweep).mockResolvedValue({ ...emptySummary(), sent: 2 });
});

describe("startScheduledMessageScheduler", () => {
  it("does not schedule outside production, and says so", () => {
    for (const env of [{}, { NODE_ENV: "development" }, { NODE_ENV: "test" }]) {
      const log = vi.fn();
      expect(startScheduledMessageScheduler(env, log)).toBe(false);
      expect(log.mock.calls[0]![0]).toContain("not scheduled outside production");
    }
    expect(schedule).not.toHaveBeenCalled();
  });

  it("schedules 09:00 Europe/London in production", () => {
    expect(startScheduledMessageScheduler(PROD, vi.fn())).toBe(true);
    expect(schedule).toHaveBeenCalledWith("0 9 * * *", expect.any(Function), { timezone: "Europe/London" });
  });
});

describe("runScheduledMessageSweep", () => {
  it("runs under its own advisory lock, with no env gate", async () => {
    const now = new Date("2026-03-30T08:00:00Z");
    const s = await runScheduledMessageSweep(now);
    expect(smsRepository.runWithAdvisoryLock).toHaveBeenCalledWith(AUTO_MESSAGE_SWEEP_LOCK_KEY, expect.any(Function));
    expect(runScheduledSweep).toHaveBeenCalledWith(now);
    expect(s.sent).toBe(2);
  });

  it("does nothing when another instance holds the lock", async () => {
    vi.mocked(smsRepository.runWithAdvisoryLock).mockResolvedValue({ acquired: false });
    const s = await runScheduledMessageSweep(new Date());
    expect(s.lockAcquired).toBe(false);
    expect(runScheduledSweep).not.toHaveBeenCalled();
  });

  it("stops when the lock connection was lost", async () => {
    vi.mocked(smsRepository.runWithAdvisoryLock).mockImplementation((async (_k: number, work: (l: { isHeld(): boolean }) => Promise<unknown>) => ({ acquired: true, result: await work({ isHeld: () => false }) })) as never);
    const s = await runScheduledMessageSweep(new Date());
    expect(s.sent).toBe(0);
    expect(runScheduledSweep).not.toHaveBeenCalled();
  });

  it("never throws", async () => {
    vi.mocked(smsRepository.runWithAdvisoryLock).mockRejectedValue(new Error("db"));
    await expect(runScheduledMessageSweep(new Date())).resolves.toMatchObject({ sent: 0 });
  });
});
