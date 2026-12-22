import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  lock: vi.fn(),
  listCandidates: vi.fn(),
  insertIfAbsent: vi.fn(),
  expireExhausted: vi.fn(),
  expireNonLive: vi.fn(),
  schedule: vi.fn(),
}));
vi.mock("../../config/database", () => ({ withTransactionLock: mocks.lock }));
vi.mock("./isell-check-selection.repository", () => ({ isellCheckSelectionRepository: { listCandidates: mocks.listCandidates } }));
vi.mock("./isell-check-request.repository", () => ({
  isellCheckRequestRepository: {
    insertIfAbsent: mocks.insertIfAbsent,
    expireExhausted: mocks.expireExhausted,
    expireNonLive: mocks.expireNonLive,
  },
}));
vi.mock("node-cron", () => ({ default: { schedule: mocks.schedule } }));

import { ISELL_CHECK_DISPATCH_LOCK_KEY, runIsellCheckDispatch, startIsellCheckDispatchScheduler } from "./isell-check.cron";

// 07:00 London on 18 Dec 2026 (GMT).
const NOW = new Date("2026-12-18T07:00:00Z");
const held = { isHeld: () => true };

const candidate = (over: Record<string, unknown> = {}) => ({
  orgId: "org-1",
  bookingId: "b-1",
  haysRef: "HAY-6765189",
  createdOn: "2026-12-16",
  effectiveDue: "2027-06-01",
  ...over,
});
beforeEach(() => {
  vi.resetAllMocks();
  vi.spyOn(console, "error").mockImplementation(() => undefined);
  mocks.lock.mockImplementation(async (_key: number, work: (l: typeof held) => Promise<void>) => ({ acquired: true, result: await work(held) }));
  mocks.listCandidates.mockResolvedValue([]);
  mocks.insertIfAbsent.mockResolvedValue({ id: "new" });
  mocks.expireExhausted.mockResolvedValue(0);
  mocks.expireNonLive.mockResolvedValue(0);
});

describe("nothing is sent to a Grok Bot", () => {
  it("the run only creates and closes requests; the reader worker does the reading", async () => {
    mocks.listCandidates.mockResolvedValue([candidate()]);
    const summary = await runIsellCheckDispatch(NOW);
    expect(summary).toEqual({ created: 1, expired: 0, expiredNonLive: 0, lockAcquired: true });
  });
});

describe("lock key", () => {
  it("is its own constant, not one used by the other jobs", () => {
    expect(ISELL_CHECK_DISPATCH_LOCK_KEY).not.toBe(7_319_046);
    // 7_319_061 was this job's old SESSION lock (can leak behind a connection pooler); 063/064 are the reader's.
    expect([7_319_042, 7_319_043, 7_319_044, 7_319_045, 7_319_046, 7_319_050, 7_319_061, 7_319_063, 7_319_064, 7_319_066]).not.toContain(ISELL_CHECK_DISPATCH_LOCK_KEY);
  });
});

describe("creating requests", () => {
  it("creates an after_booking request (target = booking date) for a booking made 2 days ago, first requested today", async () => {
    mocks.listCandidates.mockResolvedValue([candidate()]);
    const summary = await runIsellCheckDispatch(NOW);
    expect(mocks.listCandidates).toHaveBeenCalledWith("2026-12-18");
    expect(mocks.insertIfAbsent).toHaveBeenCalledTimes(1);
    expect(mocks.insertIfAbsent).toHaveBeenCalledWith({ orgId: "org-1", bookingId: "b-1", haysRef: "HAY-6765189", reason: "after_booking", targetDate: "2026-12-16", firstRequestedOn: "2026-12-18", dispatchStatus: "reader" });
    expect(summary.created).toBe(1);
    expect(mocks.lock).toHaveBeenCalledWith(ISELL_CHECK_DISPATCH_LOCK_KEY, expect.any(Function));
  });

  it("creates a pre_balance request (target = the effective due date) inside the 4 weeks", async () => {
    mocks.listCandidates.mockResolvedValue([candidate({ createdOn: "2026-06-01", effectiveDue: "2027-01-05" })]);
    await runIsellCheckDispatch(NOW);
    expect(mocks.insertIfAbsent).toHaveBeenCalledTimes(1);
    expect(mocks.insertIfAbsent.mock.calls[0][0]).toMatchObject({ reason: "pre_balance", targetDate: "2027-01-05" });
  });

  it("a moved due date is a different target date, so it asks again", async () => {
    mocks.listCandidates.mockResolvedValue([candidate({ createdOn: "2026-06-01", effectiveDue: "2027-01-05" })]);
    await runIsellCheckDispatch(NOW);
    mocks.listCandidates.mockResolvedValue([candidate({ createdOn: "2026-06-01", effectiveDue: "2027-01-12" })]);
    await runIsellCheckDispatch(NOW);
    const targets = mocks.insertIfAbsent.mock.calls.map((c) => c[0].targetDate);
    expect(targets).toEqual(["2027-01-05", "2027-01-12"]);
  });

  it("a request that already exists is not counted again (insertIfAbsent returns null)", async () => {
    mocks.listCandidates.mockResolvedValue([candidate()]);
    mocks.insertIfAbsent.mockResolvedValue(null);
    expect((await runIsellCheckDispatch(NOW)).created).toBe(0);
  });

  it("creates nothing outside the windows, without a canonical HAY ref, or without an agency", async () => {
    mocks.listCandidates.mockResolvedValue([
      candidate({ createdOn: "2026-12-17" }), // too soon
      candidate({ bookingId: "b-2", createdOn: "2026-12-01" }), // past the catch-up
      candidate({ bookingId: "b-3", haysRef: "hay-6765189" }), // not canonical
      candidate({ bookingId: "b-4", orgId: null }),
      candidate({ bookingId: "b-5", createdOn: null, effectiveDue: "2027-06-01" }),
    ]);
    expect((await runIsellCheckDispatch(NOW)).created).toBe(0);
    expect(mocks.insertIfAbsent).not.toHaveBeenCalled();
  });
});

describe("expiry and attempts", () => {
  it("gives up on requests asked 3 times on an earlier day, as 'no reply'", async () => {
    mocks.expireExhausted.mockResolvedValue(3);
    const summary = await runIsellCheckDispatch(NOW);
    expect(mocks.expireExhausted).toHaveBeenCalledWith("2026-12-18", 3);
    expect(summary.expired).toBe(3);
  });

  it("closes requests whose booking is no longer live or has departed, using the London day", async () => {
    mocks.expireNonLive.mockResolvedValue(2);
    const summary = await runIsellCheckDispatch(NOW);
    expect(mocks.expireNonLive).toHaveBeenCalledWith("2026-12-18");
    expect(summary.expiredNonLive).toBe(2);
  });

});

describe("safety", () => {
  it("does nothing when another instance holds the lock", async () => {
    mocks.lock.mockResolvedValue({ acquired: false });
    const summary = await runIsellCheckDispatch(NOW);
    expect(summary.lockAcquired).toBe(false);
    expect(mocks.listCandidates).not.toHaveBeenCalled();
  });

  it("never throws", async () => {
    mocks.lock.mockRejectedValue(new Error("db down"));
    await expect(runIsellCheckDispatch(NOW)).resolves.toMatchObject({ created: 0, lockAcquired: true });
    mocks.lock.mockImplementation(async (_k: number, work: (l: typeof held) => Promise<void>) => ({ acquired: true, result: await work(held) }));
    mocks.listCandidates.mockRejectedValue(new Error("boom"));
    await expect(runIsellCheckDispatch(NOW)).resolves.toBeDefined();
  });

});

describe("scheduler", () => {
  it("is off without ISELL_CHECK_CRON_ENABLED=true", () => {
    const log = vi.fn();
    expect(startIsellCheckDispatchScheduler({}, log)).toBe(false);
    expect(mocks.schedule).not.toHaveBeenCalled();
    expect(log.mock.calls[0][0]).toContain("OFF");
  });

  it("schedules 07:00 Europe/London when switched on", () => {
    expect(startIsellCheckDispatchScheduler({ ISELL_CHECK_CRON_ENABLED: "true" }, vi.fn())).toBe(true);
    expect(mocks.schedule).toHaveBeenCalledWith("0 7 * * *", expect.any(Function), { timezone: "Europe/London" });
  });
});
