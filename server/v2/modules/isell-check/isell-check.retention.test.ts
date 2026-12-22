import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  lock: vi.fn(),
  purge: vi.fn(),
}));
vi.mock("../../config/database", () => ({ withTransactionLock: mocks.lock }));
vi.mock("./isell-check.service", () => ({ isellCheckService: { purgeExpired: mocks.purge } }));
vi.mock("node-cron", () => ({ default: { schedule: vi.fn() } }));

import { ISELL_CHECK_PURGE_LOCK_KEY, runIsellCheckPurge } from "./isell-check.retention";

beforeEach(() => {
  vi.resetAllMocks();
  mocks.lock.mockImplementation(async (_key: number, work: () => Promise<void>) => ({ acquired: true, result: await work() }));
});

describe("iSell check retention", () => {
  it("purges under the advisory lock and reports how many", async () => {
    mocks.purge.mockResolvedValue(4);
    const now = new Date("2026-12-18T03:45:00Z");
    expect(await runIsellCheckPurge(now)).toEqual({ deleted: 4, lockAcquired: true });
    expect(mocks.lock).toHaveBeenCalledWith(ISELL_CHECK_PURGE_LOCK_KEY, expect.any(Function));
    expect(mocks.purge).toHaveBeenCalledWith(now);
  });

  it("does nothing when another instance holds the lock", async () => {
    mocks.lock.mockResolvedValue({ acquired: false });
    expect(await runIsellCheckPurge()).toEqual({ deleted: 0, lockAcquired: false });
    expect(mocks.purge).not.toHaveBeenCalled();
  });

  it("never throws", async () => {
    mocks.lock.mockRejectedValue(new Error("db down"));
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    await expect(runIsellCheckPurge()).resolves.toEqual({ deleted: 0, lockAcquired: true });
  });
});
