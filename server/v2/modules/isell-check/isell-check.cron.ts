import cron from "node-cron";
import { normaliseHaysRef } from "@shared/booking-refs";
import { withTransactionLock } from "../../config/database";
import { isellCheckRequestRepository } from "./isell-check-request.repository";
import { isellCheckSelectionRepository } from "./isell-check-selection.repository";
import {
  ISELL_CHECK_CRON,
  ISELL_CHECK_ENV_VAR,
  ISELL_CHECK_TIMEZONE,
  MAX_ATTEMPTS,
  dueRequestsFor,
  isIsellCheckCronEnabled,
  londonToday,
} from "./isell-check.schedule";

/** Arbitrary constant naming this job's Postgres advisory lock. Taken so far: 7_319_042 to 046 (sms, messages, quiet hours, activity log, iSell purge). */
// Transaction-level lock (safe behind a connection pooler). Not 7_319_061: that was a session lock, which can leak there.
export const ISELL_CHECK_DISPATCH_LOCK_KEY = 7_319_065;

export interface IsellDispatchSummary {
  /** New requests created today. */
  created: number;
  /** Requests given up on ("no reply"). */
  expired: number;
  /** Requests closed because their booking is no longer live or has departed. */
  expiredNonLive: number;
  /** False when another server instance held the lock, so this run did nothing. */
  lockAcquired: boolean;
}

function emptySummary(): IsellDispatchSummary {
  return { created: 0, expired: 0, expiredNonLive: 0, lockAcquired: true };
}

/**
 * The daily iSell check run: records which bookings are due a check (2 days after booking, 4 weeks before the balance is
 * due) for agencies on Travana's own iSell reader, and closes requests that can no longer be answered. The reader worker does
 * the reading. Idempotent within a London day. Only one server instance runs at a time (advisory lock). Never throws.
 */
export async function runIsellCheckDispatch(now: Date = new Date()): Promise<IsellDispatchSummary> {
  const summary = emptySummary();
  try {
    // One transaction: the request inserts are idempotent (insertIfAbsent), so a failed run simply rolls back and the next run redoes it.
    const outcome = await withTransactionLock(ISELL_CHECK_DISPATCH_LOCK_KEY, async () => {
      const today = londonToday(now);

      // 0. Requests on bookings that are no longer live (lost, test, switched off) or have departed are closed.
      summary.expiredNonLive = await isellCheckRequestRepository.expireNonLive(today);

      // 1. Requests that were asked MAX_ATTEMPTS times and had a full day to be answered become "no reply".
      summary.expired = await isellCheckRequestRepository.expireExhausted(today, MAX_ATTEMPTS);

      // 2. New requests for bookings that are due today. insertIfAbsent makes a re-run, or a due date that has not
      //    moved, create nothing; a moved due date is a new target date and so a new request.
      const candidates = await isellCheckSelectionRepository.listCandidates(today);
      for (const c of candidates) {
        // Only a canonical HAY ref can ever match a push.
        if (!c.orgId || normaliseHaysRef(c.haysRef) !== c.haysRef) continue;
        for (const due of dueRequestsFor(c.createdOn, c.effectiveDue, today)) {
          const row = await isellCheckRequestRepository.insertIfAbsent({
            orgId: c.orgId,
            bookingId: c.bookingId,
            haysRef: c.haysRef,
            reason: due.reason,
            targetDate: due.targetDate,
            firstRequestedOn: today,
            // Travana's own iSell reader works the request (the worker claims it): nothing is sent to a Grok Bot.
            dispatchStatus: "reader",
          });
          if (row) summary.created += 1;
        }
      }
    });
    if (!outcome.acquired) summary.lockAcquired = false;
  } catch (err) {
    console.error("[isell-check] daily dispatch failed:", err instanceof Error ? err.message : "unknown error");
  }
  return summary;
}

/**
 * Starts the 07:00 UK daily run when ISELL_CHECK_CRON_ENABLED=true, and logs which way it went. Off by default.
 */
export function startIsellCheckDispatchScheduler(
  env: Record<string, string | undefined> = process.env,
  log: (message: string) => void = console.log,
): boolean {
  if (!isIsellCheckCronEnabled(env)) {
    log(`[isell-check] daily check dispatch is OFF (set ${ISELL_CHECK_ENV_VAR}=true to enable)`);
    return false;
  }
  cron.schedule(
    ISELL_CHECK_CRON,
    async () => {
      const summary = await runIsellCheckDispatch();
      log(`[isell-check] daily dispatch: ${JSON.stringify(summary)}`);
    },
    { timezone: ISELL_CHECK_TIMEZONE },
  );
  log(`[isell-check] daily check dispatch is ON (07:00 ${ISELL_CHECK_TIMEZONE})`);
  return true;
}
