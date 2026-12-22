import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("./billing.repository", () => ({ billingRepository: { findLockState: vi.fn() } }));

import { billingLockService, BILLING_LOCK_TTL_MS, LOOKUP_ERROR_LOG_INTERVAL_MS } from "./billing-lock.service";
import { billingRepository } from "./billing.repository";

const find = vi.mocked(billingRepository.findLockState);
const lockedAt = new Date("2026-12-10T09:00:00Z");

beforeEach(() => {
  vi.resetAllMocks();
  billingLockService.clearCache();
});

describe("billingLockService.getLock", () => {
  it("is null for a manual agency even if a stale lockedAt is on the row", async () => {
    find.mockResolvedValue({ billingMode: "manual", status: "none", lockedAt, pauseResumesAt: null });
    expect(await billingLockService.getLock("o1")).toBeNull();
  });

  it("is null for a Stripe agency that is not locked, and for an agency with no account row", async () => {
    find.mockResolvedValueOnce({ billingMode: "stripe", status: "past_due", lockedAt: null, pauseResumesAt: null });
    expect(await billingLockService.getLock("o1")).toBeNull();
    find.mockResolvedValueOnce(null);
    expect(await billingLockService.getLock("o2")).toBeNull();
  });

  it("returns the status for a locked Stripe agency, with the restart date only while paused", async () => {
    const resumes = new Date("2027-01-05T00:00:00Z");
    find.mockResolvedValueOnce({ billingMode: "stripe", status: "paused", lockedAt, pauseResumesAt: resumes });
    expect(await billingLockService.getLock("o1")).toEqual({ status: "paused", pausedUntil: resumes.toISOString() });
    find.mockResolvedValueOnce({ billingMode: "stripe", status: "unpaid", lockedAt, pauseResumesAt: resumes });
    expect(await billingLockService.getLock("o2")).toEqual({ status: "unpaid", pausedUntil: null });
  });

  it("reads the database once per agency inside the TTL (including 'not locked'), then again after it", async () => {
    find.mockResolvedValue({ billingMode: "stripe", status: "active", lockedAt: null, pauseResumesAt: null });
    const t0 = 1_000_000;
    await billingLockService.getLock("o1", t0);
    await billingLockService.getLock("o1", t0 + BILLING_LOCK_TTL_MS - 1);
    expect(find).toHaveBeenCalledTimes(1);
    await billingLockService.getLock("o1", t0 + BILLING_LOCK_TTL_MS + 1);
    expect(find).toHaveBeenCalledTimes(2);
  });

  it("keeps agencies apart in the cache", async () => {
    find.mockResolvedValueOnce({ billingMode: "stripe", status: "unpaid", lockedAt, pauseResumesAt: null });
    find.mockResolvedValueOnce(null);
    expect(await billingLockService.getLock("o1")).not.toBeNull();
    expect(await billingLockService.getLock("o2")).toBeNull();
    expect(await billingLockService.getLock("o1")).not.toBeNull();
    expect(find).toHaveBeenCalledTimes(2);
  });

  it("invalidate makes the next call read fresh state", async () => {
    find.mockResolvedValueOnce({ billingMode: "stripe", status: "unpaid", lockedAt, pauseResumesAt: null });
    expect(await billingLockService.getLock("o1")).not.toBeNull();
    find.mockResolvedValueOnce({ billingMode: "stripe", status: "active", lockedAt: null, pauseResumesAt: null });
    billingLockService.invalidate("o1");
    expect(await billingLockService.getLock("o1")).toBeNull();
  });

  it("a failed lookup fails open, is remembered for one TTL (no repeated failing query) and logged at most once a minute", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => undefined);
    find.mockRejectedValue(new Error("relation org_billing_account does not exist"));
    const t0 = 5_000_000;
    expect(await billingLockService.getLock("o1", t0)).toBeNull();
    expect(await billingLockService.getLock("o1", t0 + 1000)).toBeNull();
    expect(find).toHaveBeenCalledTimes(1);
    // other agencies and later expiries still fail, but the log stays quiet inside the minute
    expect(await billingLockService.getLock("o2", t0 + 2000)).toBeNull();
    expect(await billingLockService.getLock("o1", t0 + BILLING_LOCK_TTL_MS + 1)).toBeNull();
    expect(log).toHaveBeenCalledTimes(1);
    expect(await billingLockService.getLock("o3", t0 + LOOKUP_ERROR_LOG_INTERVAL_MS + 1)).toBeNull();
    expect(log).toHaveBeenCalledTimes(2);
    log.mockRestore();
  });

  it("recovers on its own once the failing entry expires", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const t0 = 9_000_000;
    find.mockRejectedValueOnce(new Error("db down"));
    expect(await billingLockService.getLock("o1", t0)).toBeNull();
    find.mockResolvedValueOnce({ billingMode: "stripe", status: "unpaid", lockedAt, pauseResumesAt: null });
    expect(await billingLockService.getLock("o1", t0 + BILLING_LOCK_TTL_MS + 1)).not.toBeNull();
  });
});

describe("billingLockService.getStatus", () => {
  it("is a manual, unlocked 'none' for an agency without an account row", async () => {
    find.mockResolvedValue(null);
    expect(await billingLockService.getStatus("o1")).toEqual({ billingMode: "manual", status: "none", locked: false, pausedUntil: null });
  });

  it("reports locked only for Stripe agencies, and the pause date only while paused", async () => {
    const resumes = new Date("2027-01-05T00:00:00Z");
    find.mockResolvedValue({ billingMode: "stripe", status: "paused", lockedAt, pauseResumesAt: resumes });
    expect(await billingLockService.getStatus("o1")).toEqual({ billingMode: "stripe", status: "paused", locked: true, pausedUntil: resumes.toISOString() });
    find.mockResolvedValue({ billingMode: "stripe", status: "past_due", lockedAt: null, pauseResumesAt: null });
    expect(await billingLockService.getStatus("o2")).toEqual({ billingMode: "stripe", status: "past_due", locked: false, pausedUntil: null });
    find.mockResolvedValue({ billingMode: "manual", status: "none", lockedAt, pauseResumesAt: null });
    expect((await billingLockService.getStatus("o3")).locked).toBe(false);
  });

  it("`locked` is the gate's cached answer, never the database's: the two cannot disagree (no flicker)", async () => {
    // The gate cached "locked" ...
    find.mockResolvedValueOnce({ billingMode: "stripe", status: "unpaid", lockedAt, pauseResumesAt: null });
    expect(await billingLockService.getLock("o1")).not.toBeNull();
    // ... then the database says unlocked (a payment landed on another instance): until the gate's entry expires, status says locked too.
    find.mockResolvedValue({ billingMode: "stripe", status: "active", lockedAt: null, pauseResumesAt: null });
    expect((await billingLockService.getStatus("o1")).locked).toBe(true);
    // Once the gate's answer refreshes, both agree on unlocked.
    billingLockService.invalidate("o1");
    expect((await billingLockService.getStatus("o1")).locked).toBe(false);
    expect(await billingLockService.getLock("o1")).toBeNull();
  });

  it("and the other way: a lock the gate has not seen yet is not reported early", async () => {
    find.mockResolvedValueOnce({ billingMode: "stripe", status: "active", lockedAt: null, pauseResumesAt: null });
    expect(await billingLockService.getLock("o1")).toBeNull();
    find.mockResolvedValue({ billingMode: "stripe", status: "unpaid", lockedAt, pauseResumesAt: null });
    expect((await billingLockService.getStatus("o1")).locked).toBe(false);
  });
});
