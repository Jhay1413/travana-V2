import { beforeEach, describe, expect, it, vi } from "vitest";

// The global unit setup replaces this repository with a stub; this file tests the real one against a fake db.
vi.mock("./activity-log.repository", async (importActual) => importActual());

const dbMock = vi.hoisted(() => ({
  deleteResults: [] as Array<{ rowCount: number | null }>,
  deleteWhere: vi.fn(),
  selectLimit: vi.fn(),
  returningCalled: false,
}));

vi.mock("../../config/database", () => ({
  db: {
    select: () => ({ from: () => ({ where: () => ({ limit: (n: number) => { dbMock.selectLimit(n); return { subquery: true }; } }) }) }),
    delete: () => ({
      where: (cond: unknown) => {
        dbMock.deleteWhere(cond);
        return {
          returning: () => { dbMock.returningCalled = true; return Promise.resolve([]); },
          then: (resolve: (v: unknown) => unknown, reject?: (e: unknown) => unknown) =>
            Promise.resolve(dbMock.deleteResults.shift() ?? { rowCount: 0 }).then(resolve, reject),
        };
      },
    }),
  },
}));

import { activityLogRepository, PURGE_BATCH_SIZE } from "./activity-log.repository";

beforeEach(() => {
  dbMock.deleteResults = [];
  dbMock.deleteWhere.mockClear();
  dbMock.selectLimit.mockClear();
  dbMock.returningCalled = false;
});

describe("activityLogRepository.deleteOlderThan", () => {
  it("deletes in batches of 5000 until a batch comes back short, and sums the counts", async () => {
    expect(PURGE_BATCH_SIZE).toBe(5000);
    dbMock.deleteResults = [{ rowCount: 5000 }, { rowCount: 5000 }, { rowCount: 1200 }];
    const total = await activityLogRepository.deleteOlderThan(new Date("2026-01-01T00:00:00Z"));
    expect(total).toBe(11200);
    expect(dbMock.deleteWhere).toHaveBeenCalledTimes(3);
    expect(dbMock.selectLimit).toHaveBeenCalledTimes(3);
    expect(dbMock.selectLimit).toHaveBeenCalledWith(5000);
  });

  it("counts rows instead of reading every deleted id back (no RETURNING)", async () => {
    dbMock.deleteResults = [{ rowCount: 3 }];
    await activityLogRepository.deleteOlderThan(new Date());
    expect(dbMock.returningCalled).toBe(false);
  });

  it("stops after one statement when nothing is old enough, and treats a null count as 0", async () => {
    dbMock.deleteResults = [{ rowCount: null }];
    expect(await activityLogRepository.deleteOlderThan(new Date())).toBe(0);
    expect(dbMock.deleteWhere).toHaveBeenCalledTimes(1);
  });

  it("honours a smaller batch size", async () => {
    dbMock.deleteResults = [{ rowCount: 2 }, { rowCount: 1 }];
    expect(await activityLogRepository.deleteOlderThan(new Date(), 2)).toBe(3);
    expect(dbMock.selectLimit).toHaveBeenCalledWith(2);
  });
});
