import { beforeEach, describe, expect, it, vi } from "vitest";

const withTransactionLock = vi.hoisted(() => vi.fn());
const purgeExpired = vi.hoisted(() => vi.fn());
vi.mock("../../config/database", () => ({ withTransactionLock }));
vi.mock("./isell-import.service", () => ({ isellImportService: { purgeExpired } }));
vi.mock("node-cron", () => ({ default: { schedule: vi.fn() } }));

import { ISELL_IMPORT_PURGE_CRON, ISELL_IMPORT_PURGE_LOCK_KEY, runIsellImportPurge } from "./isell-import.retention";

beforeEach(() => {
  withTransactionLock.mockReset().mockImplementation(async (_key: number, fn: () => Promise<void>) => {
    await fn();
    return { acquired: true };
  });
  purgeExpired.mockReset().mockResolvedValue(2);
});

describe("expired check data purge", () => {
  it("runs daily at 03:50 under its own advisory lock", () => {
    expect(ISELL_IMPORT_PURGE_CRON).toBe("50 3 * * *");
    expect([7_319_042, 7_319_043, 7_319_044, 7_319_045, 7_319_046, 7_319_050]).not.toContain(ISELL_IMPORT_PURGE_LOCK_KEY);
  });
  it("purges and reports how many", async () => {
    const now = new Date("2026-12-28T03:50:00Z");
    expect(await runIsellImportPurge(now)).toEqual({ purged: 2, lockAcquired: true });
    expect(withTransactionLock).toHaveBeenCalledWith(ISELL_IMPORT_PURGE_LOCK_KEY, expect.any(Function));
    expect(purgeExpired).toHaveBeenCalledWith(now);
  });
  it("does nothing when another instance holds the lock", async () => {
    withTransactionLock.mockResolvedValue({ acquired: false });
    expect(await runIsellImportPurge()).toEqual({ purged: 0, lockAcquired: false });
    expect(purgeExpired).not.toHaveBeenCalled();
  });
  it("never throws", async () => {
    withTransactionLock.mockRejectedValue(new Error("db down"));
    expect(await runIsellImportPurge()).toEqual({ purged: 0, lockAcquired: true });
  });
});
