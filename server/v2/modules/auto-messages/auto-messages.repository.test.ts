import { describe, it, expect, vi, beforeEach } from "vitest";

// A chainable stand-in for the Drizzle builder: awaiting it resolves to `state.rows`, or rejects with `state.failure`.
const state = vi.hoisted(() => ({ failure: undefined as unknown, rows: [] as unknown[], inserted: undefined as unknown, updated: undefined as unknown, conflict: undefined as unknown, executed: [] as unknown[], failTimes: -1 }));
vi.mock("../../config/database", () => {
  const settle = (resolve: (v: unknown) => void, reject: (e: unknown) => void) => {
    if (state.failure && state.failTimes !== 0) {
      if (state.failTimes > 0) state.failTimes -= 1;
      return reject(state.failure);
    }
    return resolve(state.rows);
  };
  const chain: Record<string, unknown> = {};
  const self = () => chain;
  for (const m of ["select", "selectDistinct", "from", "where", "limit", "innerJoin", "groupBy", "orderBy"]) chain[m] = vi.fn(self);
  chain.then = settle;
  return {
    db: {
      ...chain,
      insert: () => ({
        values: (v: unknown) => {
          state.inserted = v;
          const after = {
            returning: async () => (state.failure ? Promise.reject(state.failure) : [{ id: "new", ...(v as object) }]),
            onConflictDoUpdate: (c: unknown) => {
              state.conflict = c;
              return { returning: async () => (state.failure ? Promise.reject(state.failure) : [{ id: "existing", ...(v as object) }]), then: (res: (x: unknown) => void, rej: (e: unknown) => void) => (state.failure ? rej(state.failure) : res(undefined)) };
            },
          };
          return after;
        },
      }),
      update: () => ({
        set: (v: unknown) => ({
          where: () => {
            state.updated = v;
            return { returning: async () => (state.failure ? Promise.reject(state.failure) : [{ id: "existing", ...(v as object) }]) };
          },
        }),
      }),
      execute: (q: unknown) => {
        state.executed.push(q);
        return state.failure ? Promise.reject(state.failure) : Promise.resolve({ rows: [] });
      },
    },
  };
});

import { autoMessagesRepository as repo, RulesUnavailableError } from "./auto-messages.repository";

const missing = Object.assign(new Error("relation does not exist"), { code: "42P01" });

beforeEach(() => {
  state.failure = undefined;
  state.rows = [];
  state.inserted = undefined;
  state.updated = undefined;
  state.conflict = undefined;
  state.executed = [];
  state.failTimes = -1;
});

describe("reading before the new tables exist reads as nothing", () => {
  it("rules, per-purpose rules, ledger, quiet hours, sent counts, sweep days and template details", async () => {
    state.failure = missing;
    expect(await repo.listRules("o1")).toEqual([]);
    expect(await repo.findRulesForPurpose("o1", "balance_reminder")).toEqual([]);
    expect(await repo.hasLedgerRow({ orgId: "o1", purpose: "balance_reminder", subjectType: "booking", subjectId: "b", periodKey: "once" })).toBe(false);
    expect(await repo.getQuietHours("o1")).toBe(false);
    expect(await repo.countSentSince("o1", new Date())).toEqual({});
    expect(await repo.listEnabledReminderDays()).toEqual([]);
    expect(await repo.findLiveTemplateDetails("o1", "c", "n")).toBeNull();
    await expect(repo.recordReminderSendsFromLog("b", new Date())).resolves.toBeUndefined();
  });

  it("recognises the error wrapped as a driver cause", async () => {
    state.failure = Object.assign(new Error("wrapped"), { cause: { code: "42P01" } });
    expect(await repo.listRules("o1")).toEqual([]);
  });

  it("any other database error is NOT hidden (the gate then sends nothing)", async () => {
    state.failure = new Error("connection reset");
    await expect(repo.findRulesForPurpose("o1", "x")).rejects.toThrow("connection reset");
    await expect(repo.listEnabledReminderDays()).rejects.toThrow("connection reset");
    await expect(repo.hasLedgerRow({ orgId: "o1", purpose: "p", subjectType: "booking", subjectId: "b", periodKey: "once" })).rejects.toThrow("connection reset");
  });
});

describe("writes", () => {
  it("a write to a missing table is a RulesUnavailableError, never a silent success", async () => {
    state.failure = missing;
    await expect(repo.upsertRule("o1", "birthday", { enabled: true }, { enabled: false, daysOffset: null }, "u1")).rejects.toBeInstanceOf(RulesUnavailableError);
    await expect(repo.setQuietHours("o1", true, "u1")).rejects.toBeInstanceOf(RulesUnavailableError);
  });

  it("inserts a new rule from the seed, with the patch on top and the org from the caller", async () => {
    state.rows = [];
    const rule = await repo.upsertRule("o1", "balance_reminder", { enabled: true }, { enabled: false, daysOffset: 14 }, "u1");
    expect(state.inserted).toMatchObject({ orgId: "o1", purpose: "balance_reminder", enabled: true, daysOffset: 14, updatedBy: "u1" });
    expect(rule.purpose).toBe("balance_reminder");
  });

  it("is one upsert on (org, purpose): the conflict sets the patch, never a second row", async () => {
    await repo.upsertRule("o1", "balance_reminder", { daysOffset: 3 }, { enabled: false, daysOffset: null }, "u1");
    expect(state.conflict).toMatchObject({ set: { daysOffset: 3, updatedBy: "u1" } });
    expect((state.conflict as { target: unknown[] }).target).toHaveLength(2);
    expect(state.updated).toBeUndefined(); // no extra "switch all off" update for a non-off patch
  });

  it("switching off also switches off every other row of the pair", async () => {
    await repo.upsertRule("o1", "balance_reminder", { enabled: false }, { enabled: true, daysOffset: 3 }, "u1");
    expect(state.updated).toMatchObject({ enabled: false, updatedBy: "u1" });
  });

  it("mirrorToExistingRules updates existing rows only, returns how many, and ignores a missing table", async () => {
    expect(await repo.mirrorToExistingRules("o1", "balance_reminder", { enabled: false }, "u1")).toBe(1);
    expect(state.updated).toMatchObject({ enabled: false, updatedBy: "u1" });
    expect(state.inserted).toBeUndefined();
    expect(await repo.mirrorToExistingRules("o1", "balance_reminder", {}, "u1")).toBe(0);
    state.failure = missing;
    expect(await repo.mirrorToExistingRules("o1", "balance_reminder", { enabled: false }, "u1")).toBe(0);
  });

  it("hasSentReminderInLog reads the log for a sent row of purpose:booking, and a missing table reads as no", async () => {
    state.rows = [{ id: "l1" }];
    expect(await repo.hasSentReminderInLog({ orgId: "o1", purpose: "balance_reminder", bookingId: "b1" })).toBe(true);
    state.rows = [];
    expect(await repo.hasSentReminderInLog({ orgId: "o1", purpose: "balance_reminder", bookingId: "b1" })).toBe(false);
    state.failure = missing;
    expect(await repo.hasSentReminderInLog({ orgId: "o1", purpose: "balance_reminder", bookingId: "b1" })).toBe(false);
  });
});

describe("reading numbers", () => {
  it("sent counts by purpose", async () => {
    state.rows = [{ purpose: "booking_confirmation", n: 4 }, { purpose: "balance_reminder", n: "2" }];
    expect(await repo.countSentSince("o1", new Date())).toEqual({ booking_confirmation: 4, balance_reminder: 2 });
  });

  it("sweep days drop nulls", async () => {
    state.rows = [{ days: 14 }, { days: null }, { days: 3 }];
    expect(await repo.listEnabledReminderDays()).toEqual([14, 3]);
  });
});

describe("upcoming reminders", () => {
  const input = { orgId: "o1", purpose: "balance_reminder" as const, fromDate: "2026-12-24", toDate: "2026-12-31", limit: 20 };

  it("returns the rows", async () => {
    state.rows = [{ bookingId: "b1" }];
    expect(await repo.listUpcomingReminderBookings(input)).toEqual([{ bookingId: "b1" }]);
  });

  it("when the ledger or departures-checks table is missing, retries without those exclusions instead of failing", async () => {
    state.failure = missing;
    state.failTimes = 1; // the first query fails, the retry succeeds
    state.rows = [{ bookingId: "b1" }];
    expect(await repo.listUpcomingReminderBookings(input)).toEqual([{ bookingId: "b1" }]);
  });

  it("any other error is thrown", async () => {
    state.failure = new Error("boom");
    await expect(repo.listUpcomingReminderBookings(input)).rejects.toThrow("boom");
  });
});
