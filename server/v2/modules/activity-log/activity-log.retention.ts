import cron from "node-cron";
import { ACTIVITY_LOG_RETENTION_DAYS } from "@shared/activity-log/activity-log.contract";
import { smsRepository } from "../sms/sms.repository";
import { activityLogService } from "./activity-log.service";

export { ACTIVITY_LOG_RETENTION_DAYS };

/** Arbitrary constant naming this job's Postgres advisory lock; different from 7_319_042/043/044 (sms, scheduled messages, quiet hours). */
export const ACTIVITY_LOG_PURGE_LOCK_KEY = 7_319_045;

/** 03:30 UK every day: quiet time, and away from the 08:00 and 09:00 message jobs. */
export const ACTIVITY_LOG_PURGE_CRON = "30 3 * * *";
export const ACTIVITY_LOG_PURGE_TIMEZONE = "Europe/London";

export interface ActivityPurgeSummary {
  deleted: number;
  /** False when another server instance held the lock, so this run did nothing. */
  lockAcquired: boolean;
}

/** Deletes rows older than the retention window. Never throws; only one server instance purges at a time. */
export async function runActivityLogPurge(now: Date = new Date()): Promise<ActivityPurgeSummary> {
  const summary: ActivityPurgeSummary = { deleted: 0, lockAcquired: true };
  try {
    const outcome = await smsRepository.runWithAdvisoryLock(ACTIVITY_LOG_PURGE_LOCK_KEY, async () => {
      summary.deleted = await activityLogService.purgeOlderThan(now);
    });
    if (!outcome.acquired) summary.lockAcquired = false;
  } catch (err) {
    console.error("[activity-log] purge failed:", err);
  }
  return summary;
}

let started = false;

/** Starts the daily purge once per process. */
export function startActivityLogRetentionScheduler(log: (message: string) => void = console.log): void {
  if (started) return;
  started = true;
  cron.schedule(
    ACTIVITY_LOG_PURGE_CRON,
    async () => {
      const summary = await runActivityLogPurge();
      if (summary.deleted > 0) log(`[activity-log] purged ${summary.deleted} rows older than ${ACTIVITY_LOG_RETENTION_DAYS} days`);
    },
    { timezone: ACTIVITY_LOG_PURGE_TIMEZONE },
  );
  log(`[activity-log] retention job scheduled (03:30 ${ACTIVITY_LOG_PURGE_TIMEZONE}, keeps ${ACTIVITY_LOG_RETENTION_DAYS} days)`);
}
