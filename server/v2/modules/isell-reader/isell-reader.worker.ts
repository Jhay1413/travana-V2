import cron from "node-cron";
import { ISELL_READER_ERROR_ACTIONS, pauseReasonForReaderError, type IsellBookingRead, type IsellReaderErrorCode } from "@shared/isell-check/isell-reader.contract";
import type { IsellPauseReason } from "@shared/isell-check/isell-settings.contract";
import { ukDateString } from "../../utils/london-dates";
import { isellCheckRequestRepository } from "../isell-check/isell-check-request.repository";
import { isellCheckService, type ReaderSubmitOutcome } from "../isell-check/isell-check.service";
import { MAX_ATTEMPTS } from "../isell-check/isell-check.schedule";
import type { ClaimedReaderJob, ClaimReaderOptions } from "../isell-check/isell-check.types";
import { isellSettingsRepository } from "../isell-settings/isell-settings.repository";
import { isellSettingsService } from "../isell-settings/isell-settings.service";
import { sql } from "drizzle-orm";
import { db, withDbTransaction } from "../../config/database";
import { IsellBlockedRequestError, isReaderError } from "./isell-reader.errors";
import { isellReaderService } from "./isell-reader.service";

// Travana's own iSell reader, run in the background: claims the open check requests of reader-mode agencies and reads each
// booking's receipts page (read only), then stores the check and turns the receipts into payments.
//
// Limits: 4 agencies at once overall, ONE worker per agency (inside this server by construction, across servers by the claim
// query), 2 to 5 seconds between one agency's bookings, at most 50 bookings per agency per run, round robin between agencies.

export const ISELL_READER_ENV_VAR = "ISELL_READER_ENABLED";
/** Every 2 minutes: "Check iSell now" is picked up within this long. */
export const ISELL_READER_CRON = "*/2 * * * *";
/**
 * Arbitrary constant naming this job's Postgres advisory lock (7_319_061 and 062 are the iSell dispatch and platform wake).
 * 7_319_064, not 063: 063 was a SESSION lock, which leaks behind a transaction-mode connection pooler (Neon "-pooler" hosts)
 * because the unlock can reach another backend; a leaked 063 must never block this worker.
 */
export const ISELL_READER_LOCK_KEY = 7_319_064;

export const READER_LIMITS = {
  concurrency: 4,
  perOrgMax: 50,
  totalMax: 200,
  gapMinMs: 2_000,
  gapMaxMs: 5_000,
  /** A claim this old is a crashed run: another run may take the request. */
  staleClaimMs: 20 * 60_000,
  /** After iSell asks us to slow down, the agency is left alone this long. */
  rateLimitBackoffMs: 10 * 60_000,
  /** This many failures in a row (network, timeout, 5xx) stop the agency's run: iSell is probably down. */
  maxConsecutiveRetries: 3,
  /** After a good login, this many bookings in a row whose page looks different mean the site changed: the agency is paused. */
  maxConsecutiveSiteChanges: 3,
  /** The agency is checked again (still connected, plan, billing) after every this many bookings of a run. */
  readinessEvery: 10,
} as const;

/** Off unless the variable is exactly "true": the worker logs in to real iSell accounts. */
export function isReaderWorkerEnabled(env: Record<string, string | undefined>): boolean {
  return env[ISELL_READER_ENV_VAR] === "true";
}

export interface ReaderTickSummary {
  /** False when another run in this process, or another server (advisory lock), was already working. */
  ran: boolean;
  claimed: number;
  stored: number;
  paymentsCreated: number;
  paymentsLinked: number;
  paymentsReplaced: number;
  failed: number;
  retried: number;
  released: number;
  /** Requests skipped because they were no longer ours or already answered. */
  skipped: number;
  orgsPaused: number;
}

function emptySummary(): ReaderTickSummary {
  return { ran: false, claimed: 0, stored: 0, paymentsCreated: 0, paymentsLinked: 0, paymentsReplaced: 0, failed: 0, retried: 0, released: 0, skipped: 0, orgsPaused: 0 };
}

/** The seams of the worker (tests pass fakes: nothing here may ever reach the network from a test). */
export interface ReaderWorkerDeps {
  now: () => Date;
  sleep: (ms: number) => Promise<void>;
  random: () => number;
  claimedBy: string;
  withLock: (work: () => Promise<void>) => Promise<{ acquired: boolean }>;
  claim: (options: ClaimReaderOptions) => Promise<ClaimedReaderJob[]>;
  release: (ids: string[]) => Promise<void>;
  /** Renews this run's claim before a read; false = the request is no longer ours or is already answered. */
  renew: (id: string) => Promise<boolean>;
  /** The agency may still be read right now. */
  ready: (orgId: string) => Promise<boolean>;
  fail: (id: string, code: string) => Promise<void>;
  retry: (id: string, code: string, maxAttempts: number) => Promise<void>;
  read: (orgId: string, haysRef: string, cachedIsellBookingId: string | null) => Promise<IsellBookingRead>;
  submit: (orgId: string, requestId: string, read: IsellBookingRead, now: Date) => Promise<ReaderSubmitOutcome>;
  pause: (orgId: string, reason: IsellPauseReason) => Promise<void>;
  noteError: (orgId: string, code: string, now: Date) => Promise<void>;
  log: (message: string) => void;
}

/** Names this server's claims (a restart gets a new name, so its old claims go stale and are taken over). */
const CLAIMED_BY = `reader-${process.pid}-${Math.random().toString(36).slice(2, 8)}`;

const defaultDeps: ReaderWorkerDeps = {
  now: () => new Date(),
  sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
  random: Math.random,
  claimedBy: CLAIMED_BY,
  // A TRANSACTION-level lock around the claim: it ends with the transaction, so it can never leak behind a connection pooler
  // the way a session lock does. The claim joins this transaction (withDbTransaction nests).
  withLock: (work) =>
    withDbTransaction(async () => {
      const res = await db.execute(sql`select pg_try_advisory_xact_lock(${ISELL_READER_LOCK_KEY}) as locked`);
      const row = (res as unknown as { rows: Array<{ locked: boolean }> }).rows[0];
      if (row?.locked !== true) return { acquired: false };
      await work();
      return { acquired: true };
    }),
  claim: (o) => isellCheckRequestRepository.claimForReader(o),
  release: (ids) => isellCheckRequestRepository.releaseClaims(ids, CLAIMED_BY),
  renew: (id) => isellCheckRequestRepository.renewClaim(id, CLAIMED_BY, new Date()),
  ready: (orgId) => isellCheckRequestRepository.isReaderReady(orgId),
  fail: (id, code) => isellCheckRequestRepository.failClaimed(id, code, CLAIMED_BY),
  retry: (id, code, max) => isellCheckRequestRepository.retryClaimed(id, code, max, CLAIMED_BY),
  read: (orgId, haysRef, cached) => isellReaderService.readBooking(orgId, haysRef, cached),
  submit: (orgId, requestId, read, now) => isellCheckService.submitFromReader(orgId, requestId, read, now),
  pause: (orgId, reason) => isellSettingsService.pause(orgId, reason, { kind: "reader", userId: null }),
  noteError: async (orgId, code, now) => {
    await isellSettingsRepository.upsert(orgId, { lastErrorCode: code.slice(0, 24), lastErrorAt: now });
  },
  log: (m) => console.log(m),
};

/** Agencies iSell asked us to slow down for: skipped until the time passes (in this process). */
const backoffUntil = new Map<string, number>();
let busy = false;
let started = false;
/** A "Check iSell now" that arrived while a run was busy: run again straight after it instead of waiting for the next tick. */
let pokePending = false;

/** Jobs grouped by agency, agencies in the order their first job was claimed (that order is the round robin). */
function groupByOrg(jobs: ClaimedReaderJob[]): Map<string, ClaimedReaderJob[]> {
  const out = new Map<string, ClaimedReaderJob[]>();
  for (const j of jobs) {
    const list = out.get(j.orgId);
    if (list) list.push(j);
    else out.set(j.orgId, [j]);
  }
  return out;
}

/** One agency's claimed bookings, one after the other. Whatever is not finished is released untouched. */
async function processOrg(orgId: string, jobs: ClaimedReaderJob[], deps: ReaderWorkerDeps, summary: ReaderTickSummary): Promise<void> {
  let consecutiveRetries = 0;
  let consecutiveSiteChanges = 0;
  let index = 0;
  const releaseFrom = async (from: number): Promise<void> => {
    const rest = jobs.slice(from).map((j) => j.id);
    if (rest.length === 0) return;
    await deps.release(rest);
    summary.released += rest.length;
  };
  try {
    for (; index < jobs.length; index += 1) {
      const job = jobs[index];
      if (index > 0) await deps.sleep(READER_LIMITS.gapMinMs + Math.floor(deps.random() * (READER_LIMITS.gapMaxMs - READER_LIMITS.gapMinMs)));
      // The agency may have been paused, switched off, locked by billing or lost its plan since the claim.
      if (index > 0 && index % READER_LIMITS.readinessEvery === 0 && !(await deps.ready(orgId))) {
        await releaseFrom(index);
        return;
      }
      // The claim is renewed before every read; a request that is no longer ours or was already answered is skipped.
      if (!(await deps.renew(job.id))) {
        summary.skipped += 1;
        continue;
      }
      try {
        const read = await deps.read(orgId, job.haysRef, job.isellBookingId);
        const out = await deps.submit(orgId, job.id, read, deps.now());
        consecutiveRetries = 0;
        consecutiveSiteChanges = 0;
        if (out.kind === "stored") {
          summary.stored += 1;
          summary.paymentsCreated += out.created;
          summary.paymentsLinked += out.linked;
          summary.paymentsReplaced += out.replaced;
        } else if (out.kind === "stale") {
          await deps.retry(job.id, "stale", MAX_ATTEMPTS);
          summary.retried += 1;
        } else {
          deps.log(`[isell-reader] request ${job.id}: ${out.kind === "ambiguous" ? "ambiguous_search" : "not_found"} (no matching booking in Travana)`);
          await deps.fail(job.id, out.kind === "ambiguous" ? "ambiguous_search" : "not_found");
          summary.failed += 1;
        }
      } catch (err) {
        // A blocked request (a redirect or link outside the allowlist) is a changed site, never retried.
        const code: IsellReaderErrorCode | null = isReaderError(err) ? err.code : err instanceof IsellBlockedRequestError ? "site_changed" : null;
        const onPage = err instanceof IsellBlockedRequestError || (isReaderError(err) && err.phase === "page");
        // Codes and error names only: never a HAY reference, a page, a login or customer data.
        // The reader's detail is a fixed label ("receipts table not found", a blocked hop's path and key NAMES): never page text.
        const detail = isReaderError(err) && err.detail ? ` (${err.detail})` : err instanceof IsellBlockedRequestError ? ` (${err.message.slice(0, 200)})` : "";
        deps.log(`[isell-reader] request ${job.id}: ${code ?? `unexpected ${err instanceof Error ? err.name : "error"}: ${err instanceof Error ? err.message.slice(0, 200) : ""}`}${code ? detail : ""}`);
        if (code === "site_changed" && onPage) {
          // After a good login a page that looks different is THIS booking's problem: fail it. Three in a row means the site changed.
          await deps.fail(job.id, "site_changed");
          summary.failed += 1;
          consecutiveSiteChanges += 1;
          if (consecutiveSiteChanges >= READER_LIMITS.maxConsecutiveSiteChanges) {
            await deps.noteError(orgId, "site_changed", deps.now());
            await deps.pause(orgId, "site_changed");
            summary.orgsPaused += 1;
            await releaseFrom(index + 1);
            return;
          }
          continue;
        }
        const action = code ? ISELL_READER_ERROR_ACTIONS[code] : "retry";
        if (action === "pause") {
          const reason = code ? pauseReasonForReaderError(code) : null;
          await deps.noteError(orgId, code ?? "internal", deps.now());
          if (reason) {
            await deps.pause(orgId, reason);
            summary.orgsPaused += 1;
          }
          await releaseFrom(index);
          return;
        }
        if (action === "back_off") {
          if (code === "rate_limited") backoffUntil.set(orgId, deps.now().getTime() + READER_LIMITS.rateLimitBackoffMs);
          await deps.noteError(orgId, code ?? "internal", deps.now());
          await releaseFrom(index);
          return;
        }
        if (action === "fail_job") {
          await deps.fail(job.id, code ?? "internal");
          summary.failed += 1;
          continue;
        }
        // retry: network, timeout, 5xx, or something unexpected. Counts toward the request's 3 attempts.
        await deps.retry(job.id, code ?? "internal", MAX_ATTEMPTS);
        summary.retried += 1;
        consecutiveRetries += 1;
        if (consecutiveRetries >= READER_LIMITS.maxConsecutiveRetries) {
          await deps.noteError(orgId, code ?? "internal", deps.now());
          await releaseFrom(index + 1);
          return;
        }
      }
    }
  } catch (err) {
    // A failure of our own bookkeeping: give the unfinished requests back and let the next run try again.
    deps.log(`[isell-reader] agency run stopped: ${err instanceof Error ? err.message : "unknown error"}`);
    await releaseFrom(index).catch(() => undefined);
  }
}

/** Runs the agencies with at most `limit` at a time. */
async function runPool(orgs: [string, ClaimedReaderJob[]][], limit: number, work: (orgId: string, jobs: ClaimedReaderJob[]) => Promise<void>): Promise<void> {
  let next = 0;
  const runners = Array.from({ length: Math.min(limit, orgs.length) }, async () => {
    while (next < orgs.length) {
      const [orgId, jobs] = orgs[next];
      next += 1;
      await work(orgId, jobs);
    }
  });
  await Promise.all(runners);
}

/** One pass: claim (under the advisory lock), then read. Never throws. Only one pass runs at a time in this process. */
export async function runReaderTick(deps: ReaderWorkerDeps = defaultDeps): Promise<ReaderTickSummary> {
  const summary = emptySummary();
  if (busy) return summary;
  busy = true;
  try {
    const now = deps.now();
    let claimed: ClaimedReaderJob[] = [];
    const lock = await deps.withLock(async () => {
      claimed = await deps.claim({
        now,
        todayYmd: ukDateString(now),
        claimedBy: deps.claimedBy,
        perOrgMax: READER_LIMITS.perOrgMax,
        totalMax: READER_LIMITS.totalMax,
        maxAttempts: MAX_ATTEMPTS,
        staleClaimMs: READER_LIMITS.staleClaimMs,
      });
    });
    if (!lock.acquired) return summary;
    summary.ran = true;
    summary.claimed = claimed.length;

    // Agencies iSell asked us to slow down for are given back untouched.
    const waiting = claimed.filter((j) => (backoffUntil.get(j.orgId) ?? 0) > now.getTime());
    if (waiting.length > 0) {
      await deps.release(waiting.map((j) => j.id));
      summary.released += waiting.length;
    }
    const waitingIds = new Set(waiting.map((j) => j.id));
    const orgs = Array.from(groupByOrg(claimed.filter((j) => !waitingIds.has(j.id))));
    await runPool(orgs, READER_LIMITS.concurrency, (orgId, jobs) => processOrg(orgId, jobs, deps, summary));
  } catch (err) {
    deps.log(`[isell-reader] tick failed: ${err instanceof Error ? err.message : "unknown error"}`);
  } finally {
    busy = false;
    if (pokePending && started) {
      pokePending = false;
      setImmediate(() => {
        void runReaderTick().then(logCheckNowRun);
      });
    }
  }
  return summary;
}

/**
 * Asks the worker to look for work now instead of at the next 2-minute tick ("Check iSell now"). Does nothing (false) when the
 * worker is not switched on in this process; the request then simply waits.
 */
export function pokeIsellReader(): boolean {
  if (!started) return false;
  // A run in progress has already claimed its work, so a new request would wait for the next tick: ask for another run.
  if (busy) {
    pokePending = true;
    return true;
  }
  setImmediate(() => {
    void runReaderTick().then(logCheckNowRun);
  });
  return true;
}

/** "Check iSell now" runs always say what they did, so a press that finds nothing is visible in the server log. */
function logCheckNowRun(s: ReaderTickSummary): void {
  if (!s.ran) {
    console.log("[isell-reader] check-now: another run holds the lock; it will be picked up next");
    return;
  }
  console.log(`[isell-reader] check-now: ${JSON.stringify(s)}${s.claimed === 0 ? " (nothing ready to read: is the agency Connected with a confirmed trading name, under its daily cap, and the booking live?)" : ""}`);
}

/** Starts the 2-minute worker when ISELL_READER_ENABLED=true, and logs which way it went. */
export function startIsellReaderWorker(env: Record<string, string | undefined> = process.env, log: (message: string) => void = console.log): boolean {
  if (!isReaderWorkerEnabled(env)) {
    log(`[isell-reader] worker is OFF (set ${ISELL_READER_ENV_VAR}=true to enable)`);
    return false;
  }
  started = true;
  cron.schedule(ISELL_READER_CRON, () => {
    void runReaderTick().then((s) => {
      if (s.claimed > 0) log(`[isell-reader] ${JSON.stringify(s)}`);
    });
  });
  log("[isell-reader] worker is ON (every 2 minutes)");
  return true;
}

/** Test seam: forgets the in-process state (busy flag, backoffs, started). */
export function resetReaderWorkerState(): void {
  busy = false;
  started = false;
  pokePending = false;
  backoffUntil.clear();
}
