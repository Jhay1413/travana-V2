import cron from "node-cron";
import { ISELL_LIMITS } from "@shared/isell-check/isell-check.contract";
import { withTransactionLock } from "../../config/database";
import { isellCheckService } from "./isell-check.service";

/** Arbitrary constant naming this job's Postgres advisory lock (7_319_042 to 045 are taken by sms, messages, quiet hours, activity log). */
// Transaction-level lock (safe behind a connection pooler). Not 7_319_046: that was a session lock, which can leak there.
export const ISELL_CHECK_PURGE_LOCK_KEY = 7_319_066;

/** 03:45 UK every day: quiet time, after the 03:30 activity-log purge. */
export const ISELL_CHECK_PURGE_CRON = "45 3 * * *";
export const ISELL_CHECK_PURGE_TIMEZONE = "Europe/London";

export interface IsellPurgeSummary {
  deleted: number;
  /** False when another server instance held the lock, so this run did nothing. */
  lockAcquired: boolean;
}

/** Deletes iSell checks older than 24 months. Never throws; only one server instance purges at a time. */
export async function runIsellCheckPurge(now: Date = new Date()): Promise<IsellPurgeSummary> {
  const summary: IsellPurgeSummary = { deleted: 0, lockAcquired: true };
  try {
    const outcome = await withTransactionLock(ISELL_CHECK_PURGE_LOCK_KEY, async () => {
      summary.deleted = await isellCheckService.purgeExpired(now);
    });
    if (!outcome.acquired) summary.lockAcquired = false;
  } catch (err) {
    console.error("[isell-check] purge failed:", err);
  }
  return summary;
}

let started = false;

/** Starts the daily purge once per process. */
export function startIsellCheckRetentionScheduler(log: (message: string) => void = console.log): void {
  if (started) return;
  started = true;
  cron.schedule(
    ISELL_CHECK_PURGE_CRON,
    async () => {
      const summary = await runIsellCheckPurge();
      if (summary.deleted > 0) log(`[isell-check] purged ${summary.deleted} checks older than ${ISELL_LIMITS.historyMonths} months`);
    },
    { timezone: ISELL_CHECK_PURGE_TIMEZONE },
  );
  log(`[isell-check] retention job scheduled (03:45 ${ISELL_CHECK_PURGE_TIMEZONE}, keeps ${ISELL_LIMITS.historyMonths} months)`);
}
