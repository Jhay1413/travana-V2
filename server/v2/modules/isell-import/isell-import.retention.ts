import cron from "node-cron";
import { ISELL_IMPORT_LIMITS } from "@shared/isell-import/isell-import.contract";
import { withTransactionLock } from "../../config/database";
import { isellImportService } from "./isell-import.service";

/** Arbitrary constant naming this job's Postgres advisory lock (7_319_042 to 046 are taken by sms, messages, quiet hours, activity log, iSell checks). */
export const ISELL_IMPORT_PURGE_LOCK_KEY = 7_319_047;

/** 03:50 UK every day: after the 03:45 iSell check purge. */
export const ISELL_IMPORT_PURGE_CRON = "50 3 * * *";
export const ISELL_IMPORT_PURGE_TIMEZONE = "Europe/London";

export interface IsellImportPurgeSummary {
  purged: number;
  /** False when another server instance held the lock, so this run did nothing. */
  lockAcquired: boolean;
}

/** Deletes the sealed review data (personal data) of imports whose 7-day hold ran out. Never throws; one server instance at a time. */
export async function runIsellImportPurge(now: Date = new Date()): Promise<IsellImportPurgeSummary> {
  const summary: IsellImportPurgeSummary = { purged: 0, lockAcquired: true };
  try {
    // A TRANSACTION-level lock (never a session one: those leak behind the connection pooler).
    const outcome = await withTransactionLock(ISELL_IMPORT_PURGE_LOCK_KEY, async () => {
      summary.purged = await isellImportService.purgeExpired(now);
    });
    if (!outcome.acquired) summary.lockAcquired = false;
  } catch (err) {
    console.error("[isell-import] purge failed:", err instanceof Error ? err.message : "error");
  }
  return summary;
}

let started = false;

/** Starts the daily purge once per process. (Reading an expired import also clears it, so the job only tidies what nobody opened.) */
export function startIsellImportRetentionScheduler(log: (message: string) => void = console.log): void {
  if (started) return;
  started = true;
  cron.schedule(
    ISELL_IMPORT_PURGE_CRON,
    async () => {
      const summary = await runIsellImportPurge();
      if (summary.purged > 0) log(`[isell-import] cleared ${summary.purged} expired iSell import check(s)`);
    },
    { timezone: ISELL_IMPORT_PURGE_TIMEZONE },
  );
  log(`[isell-import] retention job scheduled (03:50 ${ISELL_IMPORT_PURGE_TIMEZONE}, keeps ${ISELL_IMPORT_LIMITS.reviewDays} days)`);
}
