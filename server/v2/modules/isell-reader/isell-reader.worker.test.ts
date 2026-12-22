import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ schedule: vi.fn() }));
vi.mock("node-cron", () => ({ default: { schedule: mocks.schedule } }));
const dbMocks = vi.hoisted(() => ({ execute: vi.fn(), withDbTransaction: vi.fn(async (fn: () => Promise<unknown>) => fn()) }));
vi.mock("../../config/database", () => ({ db: { execute: dbMocks.execute }, withDbTransaction: dbMocks.withDbTransaction }));
vi.mock("../isell-check/isell-check-request.repository", () => ({ isellCheckRequestRepository: {} }));
vi.mock("../isell-check/isell-check.service", () => ({ isellCheckService: {} }));
vi.mock("../isell-settings/isell-settings.repository", () => ({ isellSettingsRepository: {} }));
vi.mock("../isell-settings/isell-settings.service", () => ({ isellSettingsService: {} }));
vi.mock("./isell-reader.service", () => ({ isellReaderService: {} }));

import type { IsellBookingRead } from "@shared/isell-check/isell-reader.contract";
import type { ClaimedReaderJob } from "../isell-check/isell-check.types";
import { IsellBlockedRequestError, IsellReaderError } from "./isell-reader.errors";
import {
  ISELL_READER_CRON,
  ISELL_READER_LOCK_KEY,
  READER_LIMITS,
  isReaderWorkerEnabled,
  pokeIsellReader,
  resetReaderWorkerState,
  runReaderTick,
  startIsellReaderWorker,
  type ReaderWorkerDeps,
} from "./isell-reader.worker";

const NOW = new Date("2026-12-21T10:00:00Z");
const job = (id: string, orgId = "org-1", over: Partial<ClaimedReaderJob> = {}): ClaimedReaderJob => ({ id, orgId, bookingId: `b-${id}`, haysRef: "HAY-6435106", attempts: 0, reason: "manual", isellBookingId: null, ...over });
const bookingRead = { haysRef: "HAY-6435106" } as IsellBookingRead;
const stored = { kind: "stored" as const, result: { status: "created" as const, checkId: "c", bookingId: "b", serverFlags: [] }, created: 2, linked: 1, replaced: 1 };

function makeDeps(jobs: ClaimedReaderJob[], over: Partial<ReaderWorkerDeps> = {}) {
  const deps = {
    now: () => NOW,
    sleep: vi.fn(async () => undefined),
    random: () => 0.5,
    claimedBy: "reader-test",
    withLock: vi.fn(async (work: () => Promise<void>) => {
      await work();
      return { acquired: true };
    }),
    claim: vi.fn(async () => jobs),
    release: vi.fn(async () => undefined),
    renew: vi.fn(async () => true),
    ready: vi.fn(async () => true),
    fail: vi.fn(async () => undefined),
    retry: vi.fn(async () => undefined),
    read: vi.fn(async () => bookingRead),
    submit: vi.fn(async () => stored),
    pause: vi.fn(async () => undefined),
    noteError: vi.fn(async () => undefined),
    log: vi.fn(),
    ...over,
  };
  return deps;
}

beforeEach(() => {
  vi.resetAllMocks();
  resetReaderWorkerState();
});

describe("the claim", () => {
  it("claims under the advisory lock with the day, the limits and this run's name, and does nothing without the lock", async () => {
    const deps = makeDeps([job("1")]);
    await runReaderTick(deps);
    expect(deps.claim).toHaveBeenCalledWith({ now: NOW, todayYmd: "2026-12-21", claimedBy: "reader-test", perOrgMax: 50, totalMax: 200, maxAttempts: 3, staleClaimMs: 20 * 60_000 });
    const none = makeDeps([job("1")], { withLock: vi.fn(async () => ({ acquired: false })) });
    expect(await runReaderTick(none)).toMatchObject({ ran: false, claimed: 0 });
    expect(none.read).not.toHaveBeenCalled();
  });

  it("its lock key is its own", () => {
    // 7_319_063 was the old SESSION lock, which can leak behind a connection pooler: never reuse it.
    expect([7_319_042, 7_319_043, 7_319_044, 7_319_045, 7_319_046, 7_319_047, 7_319_050, 7_319_061, 7_319_062, 7_319_063]).not.toContain(ISELL_READER_LOCK_KEY);
  });

  it("two passes never overlap in one process", async () => {
    let finish: () => void = () => undefined;
    const slow = makeDeps([job("1")], { read: vi.fn(() => new Promise<IsellBookingRead>((resolve) => { finish = () => resolve(bookingRead); })) });
    const first = runReaderTick(slow);
    await new Promise((r) => setImmediate(r));
    const second = await runReaderTick(makeDeps([job("2")]));
    expect(second.ran).toBe(false);
    finish();
    expect((await first).stored).toBe(1);
  });
});

describe("reading", () => {
  it("reads each booking and stores it, passing the request id and the cached iSell id; sums what was written", async () => {
    const deps = makeDeps([job("1", "org-1", { isellBookingId: "90666205" })]);
    const s = await runReaderTick(deps);
    expect(deps.read).toHaveBeenCalledWith("org-1", "HAY-6435106", "90666205");
    expect(deps.submit).toHaveBeenCalledWith("org-1", "1", bookingRead, NOW);
    expect(s).toMatchObject({ ran: true, claimed: 1, stored: 1, paymentsCreated: 2, paymentsLinked: 1, paymentsReplaced: 1 });
  });

  it("2 to 5 seconds between one agency's bookings, none before the first", async () => {
    const deps = makeDeps([job("1"), job("2"), job("3")]);
    await runReaderTick(deps);
    expect(deps.sleep).toHaveBeenCalledTimes(2);
    for (const [ms] of deps.sleep.mock.calls as unknown as [number][]) {
      expect(ms).toBeGreaterThanOrEqual(READER_LIMITS.gapMinMs);
      expect(ms).toBeLessThanOrEqual(READER_LIMITS.gapMaxMs);
    }
  });

  it("at most 4 agencies at once and never two bookings of one agency at once", async () => {
    let active = 0;
    let peak = 0;
    const perOrg = new Map<string, number>();
    let overlapInOrg = false;
    const read = vi.fn(async (orgId: string) => {
      active += 1;
      peak = Math.max(peak, active);
      perOrg.set(orgId, (perOrg.get(orgId) ?? 0) + 1);
      if ((perOrg.get(orgId) ?? 0) > 1) overlapInOrg = true;
      await new Promise((r) => setTimeout(r, 5));
      perOrg.set(orgId, (perOrg.get(orgId) ?? 0) - 1);
      active -= 1;
      return bookingRead;
    });
    const jobs = ["a", "b", "c", "d", "e", "f"].flatMap((o) => [job(`${o}1`, o), job(`${o}2`, o)]);
    const deps = makeDeps(jobs, { read });
    await runReaderTick(deps);
    expect(peak).toBe(4);
    expect(overlapInOrg).toBe(false);
    expect(deps.submit).toHaveBeenCalledTimes(12);
  });
});

const failWithCode = (code: ConstructorParameters<typeof IsellReaderError>[0]) => vi.fn(async () => { throw new IsellReaderError(code); });

describe("errors", () => {
  const failWith = (code: ConstructorParameters<typeof IsellReaderError>[0]) => vi.fn(async () => { throw new IsellReaderError(code); });

  it.each([
    ["bad_login", "bad_login"],
    ["needs_mfa", "needs_mfa"],
    ["captcha", "captcha"],
    ["locked", "locked"],
    ["wrong_agency", "wrong_agency"],
    ["site_changed", "site_changed"],
    ["credentials_unreadable", "bad_login"],
  ] as const)("%s pauses the agency (%s) and gives the rest of its bookings back untouched", async (code, reason) => {
    const deps = makeDeps([job("1"), job("2"), job("3"), job("9", "org-2")], { read: vi.fn(async (orgId: string) => { if (orgId === "org-1") throw new IsellReaderError(code); return bookingRead; }) });
    const s = await runReaderTick(deps);
    expect(deps.pause).toHaveBeenCalledWith("org-1", reason);
    expect(deps.release).toHaveBeenCalledWith(["1", "2", "3"]);
    expect(deps.retry).not.toHaveBeenCalled();
    expect(deps.noteError).toHaveBeenCalledWith("org-1", code, NOW);
    // The other agency carries on.
    expect(deps.submit).toHaveBeenCalledWith("org-2", "9", bookingRead, NOW);
    expect(s).toMatchObject({ orgsPaused: 1, released: 3, stored: 1 });
  });

  it("no_credentials stops the agency without pausing it", async () => {
    const deps = makeDeps([job("1"), job("2")], { read: failWith("no_credentials") });
    const s = await runReaderTick(deps);
    expect(deps.pause).not.toHaveBeenCalled();
    expect(deps.release).toHaveBeenCalledWith(["1", "2"]);
    expect(s.orgsPaused).toBe(0);
  });

  it.each(["not_found", "wrong_booking", "ambiguous_search"] as const)("%s fails that one request and carries on with the next", async (code) => {
    const read = vi.fn().mockRejectedValueOnce(new IsellReaderError(code)).mockResolvedValue(bookingRead);
    const deps = makeDeps([job("1"), job("2")], { read });
    const s = await runReaderTick(deps);
    expect(deps.fail).toHaveBeenCalledWith("1", code);
    expect(deps.submit).toHaveBeenCalledWith("org-1", "2", bookingRead, NOW);
    expect(deps.pause).not.toHaveBeenCalled();
    expect(s).toMatchObject({ failed: 1, stored: 1 });
  });

  it.each(["network", "timeout", "http_5xx"] as const)("%s counts toward the 3 attempts and carries on", async (code) => {
    const read = vi.fn().mockRejectedValueOnce(new IsellReaderError(code)).mockResolvedValue(bookingRead);
    const deps = makeDeps([job("1"), job("2")], { read });
    const s = await runReaderTick(deps);
    expect(deps.retry).toHaveBeenCalledWith("1", code, 3);
    expect(s).toMatchObject({ retried: 1, stored: 1 });
  });

  it("three failures in a row mean iSell is down: the agency's run stops and the rest is given back", async () => {
    const deps = makeDeps([job("1"), job("2"), job("3"), job("4"), job("5")], { read: failWith("network") });
    const s = await runReaderTick(deps);
    expect(deps.retry).toHaveBeenCalledTimes(3);
    expect(deps.release).toHaveBeenCalledWith(["4", "5"]);
    expect(s).toMatchObject({ retried: 3, released: 2 });
  });

  it("an unexpected error is retried like a network failure, never thrown", async () => {
    const deps = makeDeps([job("1")], { read: vi.fn(async () => { throw new Error("boom"); }) });
    await expect(runReaderTick(deps)).resolves.toMatchObject({ retried: 1 });
    expect(deps.retry).toHaveBeenCalledWith("1", "internal", 3);
  });

  it("rate_limited backs the agency off: given back now and skipped on the next passes for 10 minutes", async () => {
    const deps = makeDeps([job("1"), job("2")], { read: failWith("rate_limited") });
    await runReaderTick(deps);
    expect(deps.release).toHaveBeenCalledWith(["1", "2"]);
    expect(deps.retry).not.toHaveBeenCalled();
    const again = makeDeps([job("3")]);
    await runReaderTick(again);
    expect(again.read).not.toHaveBeenCalled();
    expect(again.release).toHaveBeenCalledWith(["3"]);
    const later = makeDeps([job("4")], { now: () => new Date(NOW.getTime() + READER_LIMITS.rateLimitBackoffMs + 1) });
    await runReaderTick(later);
    expect(later.read).toHaveBeenCalled();
  });

  it("awaiting_confirmation backs off without counting an attempt", async () => {
    const deps = makeDeps([job("1")], { read: failWith("awaiting_confirmation") });
    await runReaderTick(deps);
    expect(deps.release).toHaveBeenCalledWith(["1"]);
    expect(deps.retry).not.toHaveBeenCalled();
    expect(deps.pause).not.toHaveBeenCalled();
  });

  it("a booking that no longer matches is failed; a stale check is retried", async () => {
    const submit = vi.fn().mockResolvedValueOnce({ kind: "unmatched" }).mockResolvedValueOnce({ kind: "ambiguous" }).mockResolvedValueOnce({ kind: "stale" });
    const deps = makeDeps([job("1"), job("2"), job("3")], { submit });
    await runReaderTick(deps);
    expect(deps.fail).toHaveBeenNthCalledWith(1, "1", "not_found");
    expect(deps.fail).toHaveBeenNthCalledWith(2, "2", "ambiguous_search");
    expect(deps.retry).toHaveBeenCalledWith("3", "stale", 3);
  });

  it("a failure of its own bookkeeping gives the unfinished requests back and the pass still ends", async () => {
    const deps = makeDeps([job("1"), job("2")], { submit: vi.fn(async () => { throw new IsellReaderError("network"); }), retry: vi.fn(async () => { throw new Error("db down"); }) });
    await expect(runReaderTick(deps)).resolves.toMatchObject({ ran: true });
    expect(deps.release).toHaveBeenCalledWith(["1", "2"]);
  });
});

describe("claim renewal, readiness and page-level site changes", () => {
  const pageError = (code: ConstructorParameters<typeof IsellReaderError>[0]) => {
    const e = new IsellReaderError(code);
    e.phase = "page";
    return e;
  };

  it("renews the claim before every read and skips a request that is no longer ours or already answered", async () => {
    const renew = vi.fn().mockResolvedValueOnce(false).mockResolvedValue(true);
    const deps = makeDeps([job("1"), job("2")], { renew });
    const s = await runReaderTick(deps);
    expect(renew).toHaveBeenNthCalledWith(1, "1");
    expect(renew).toHaveBeenNthCalledWith(2, "2");
    expect(deps.read).toHaveBeenCalledTimes(1);
    expect(deps.submit).toHaveBeenCalledWith("org-1", "2", bookingRead, NOW);
    expect(s).toMatchObject({ skipped: 1, stored: 1 });
  });

  it("checks the agency is still ready after every 10 bookings and gives the rest back when it is not", async () => {
    const jobs = Array.from({ length: 25 }, (_, i) => job(String(i + 1)));
    const ready = vi.fn().mockResolvedValueOnce(true).mockResolvedValueOnce(false);
    const deps = makeDeps(jobs, { ready });
    const s = await runReaderTick(deps);
    expect(ready).toHaveBeenCalledTimes(2);
    expect(deps.read).toHaveBeenCalledTimes(20);
    expect(deps.release).toHaveBeenCalledWith(jobs.slice(20).map((j) => j.id));
    expect(s).toMatchObject({ stored: 20, released: 5 });
    expect(deps.pause).not.toHaveBeenCalled();
  });

  it("a page that looks different AFTER a good login fails that booking only, without pausing the agency", async () => {
    const read = vi.fn().mockRejectedValueOnce(pageError("site_changed")).mockResolvedValue(bookingRead);
    const deps = makeDeps([job("1"), job("2")], { read });
    const s = await runReaderTick(deps);
    expect(deps.fail).toHaveBeenCalledWith("1", "site_changed");
    expect(deps.pause).not.toHaveBeenCalled();
    expect(deps.retry).not.toHaveBeenCalled();
    expect(s).toMatchObject({ failed: 1, stored: 1, orgsPaused: 0 });
  });

  it("three such bookings in a row pause the agency (site_changed) and give the rest back; a success in between resets the count", async () => {
    const jobs = [job("1"), job("2"), job("3"), job("4"), job("5")];
    const deps = makeDeps(jobs, { read: vi.fn(async () => { throw pageError("site_changed"); }) });
    const s = await runReaderTick(deps);
    expect(deps.fail).toHaveBeenCalledTimes(3);
    expect(deps.pause).toHaveBeenCalledWith("org-1", "site_changed");
    expect(deps.release).toHaveBeenCalledWith(["4", "5"]);
    expect(s).toMatchObject({ failed: 3, orgsPaused: 1, released: 2 });

    const seq = vi.fn().mockRejectedValueOnce(pageError("site_changed")).mockRejectedValueOnce(pageError("site_changed")).mockResolvedValueOnce(bookingRead).mockRejectedValueOnce(pageError("site_changed")).mockRejectedValueOnce(pageError("site_changed"));
    const again = makeDeps([job("1"), job("2"), job("3"), job("4"), job("5")], { read: seq });
    await runReaderTick(again);
    expect(again.pause).not.toHaveBeenCalled();
  });

  it("site_changed at LOGIN (no page phase) pauses at once", async () => {
    const deps = makeDeps([job("1"), job("2")], { read: failWithCode("site_changed") });
    await runReaderTick(deps);
    expect(deps.pause).toHaveBeenCalledWith("org-1", "site_changed");
    expect(deps.fail).not.toHaveBeenCalled();
  });

  it("a blocked request is a changed site and is never retried", async () => {
    const deps = makeDeps([job("1")], { read: vi.fn(async () => { throw new IsellBlockedRequestError("GET", "other host"); }) });
    await runReaderTick(deps);
    expect(deps.fail).toHaveBeenCalledWith("1", "site_changed");
    expect(deps.retry).not.toHaveBeenCalled();
  });
});

describe("switch and poke", () => {
  it("is on only for the exact string true", () => {
    expect(isReaderWorkerEnabled({})).toBe(false);
    expect(isReaderWorkerEnabled({ ISELL_READER_ENABLED: "1" })).toBe(false);
    expect(isReaderWorkerEnabled({ ISELL_READER_ENABLED: "TRUE" })).toBe(false);
    expect(isReaderWorkerEnabled({ ISELL_READER_ENABLED: "true" })).toBe(true);
  });

  it("off: nothing is scheduled and a poke does nothing", () => {
    const log = vi.fn();
    expect(startIsellReaderWorker({}, log)).toBe(false);
    expect(mocks.schedule).not.toHaveBeenCalled();
    expect(log.mock.calls[0][0]).toContain("OFF");
    expect(pokeIsellReader()).toBe(false);
  });

  it("a poke while a run is busy is not lost: another run starts straight after it (not at the next tick)", async () => {
    dbMocks.withDbTransaction.mockImplementation(async (fn: () => Promise<unknown>) => fn());
    const lockCalls = dbMocks.execute.mockResolvedValue({ rows: [{ locked: false }] });
    expect(startIsellReaderWorker({ ISELL_READER_ENABLED: "true" }, vi.fn())).toBe(true);

    let finishClaim: () => void = () => undefined;
    const deps = makeDeps([], { claim: vi.fn(() => new Promise<ClaimedReaderJob[]>((resolve) => (finishClaim = () => resolve([])))) });
    const running = runReaderTick(deps);
    await new Promise((r) => setImmediate(r));

    expect(pokeIsellReader()).toBe(true); // accepted while busy: remembered, not run now
    expect(lockCalls).not.toHaveBeenCalled();

    finishClaim();
    await running;
    await new Promise((r) => setImmediate(r));
    await new Promise((r) => setImmediate(r));
    // The follow-up run (default deps) went for the advisory lock right away.
    expect(lockCalls).toHaveBeenCalledTimes(1);
  });

  it("the default lock is a TRANSACTION lock (pg_try_advisory_xact_lock) taken inside one transaction around the claim", async () => {
    dbMocks.withDbTransaction.mockImplementation(async (fn: () => Promise<unknown>) => fn());
    dbMocks.execute.mockResolvedValue({ rows: [{ locked: false }] });
    expect(startIsellReaderWorker({ ISELL_READER_ENABLED: "true" }, vi.fn())).toBe(true);
    pokeIsellReader();
    await new Promise((r) => setImmediate(r));
    await new Promise((r) => setImmediate(r));
    expect(dbMocks.withDbTransaction).toHaveBeenCalled();
    const query = JSON.stringify(dbMocks.execute.mock.calls[0][0]);
    expect(query).toContain("pg_try_advisory_xact_lock");
    expect(query).not.toContain("pg_advisory_unlock");
  });

  it("on: schedules every 2 minutes and a poke is accepted", () => {
    expect(startIsellReaderWorker({ ISELL_READER_ENABLED: "true" }, vi.fn())).toBe(true);
    expect(mocks.schedule).toHaveBeenCalledWith(ISELL_READER_CRON, expect.any(Function));
    expect(ISELL_READER_CRON).toBe("*/2 * * * *");
    expect(pokeIsellReader()).toBe(true);
  });
});
