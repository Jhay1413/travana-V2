import cron from "node-cron";
import { smsRepository } from "../sms/sms.repository";
import { usageAlertService, type UsageAlertSummary } from "./usage-alert.service";

/** Arbitrary constant naming this job's Postgres advisory lock; no other job uses it. */
export const USAGE_ALERT_LOCK_KEY = 7_319_070;

/** Five past every hour, UK time. */
export const USAGE_ALERT_CRON = "5 * * * *";
export const USAGE_ALERT_TIMEZONE = "Europe/London";

/** The job is OFF unless this is exactly "true" (it emails agency owners). */
export function shouldScheduleUsageAlerts(env: Record<string, string | undefined>): boolean {
  return env.USAGE_ALERTS_CRON_ENABLED === "true";
}

export interface UsageAlertRun {
  /** False when the lock was not taken (another server instance held it, or taking it failed): nothing was done. */
  lockAcquired: boolean;
  summary: UsageAlertSummary | null;
}

/** One alert pass under a cross-instance advisory lock. Never throws. */
export async function runUsageAlerts(now: Date = new Date()): Promise<UsageAlertRun> {
  let locked = false;
  try {
    const outcome = await smsRepository.runWithAdvisoryLock(USAGE_ALERT_LOCK_KEY, () => {
      locked = true;
      return usageAlertService.run(now);
    });
    return outcome.acquired ? { lockAcquired: true, summary: outcome.result } : { lockAcquired: false, summary: null };
  } catch (err) {
    console.error("[usage-alerts] run failed:", err);
    return { lockAcquired: locked, summary: null };
  }
}

let started = false;

/** Starts the hourly run once per process; returns whether it was scheduled. */
export function startUsageAlertScheduler(
  env: Record<string, string | undefined> = process.env,
  log: (message: string) => void = console.log,
): boolean {
  if (!shouldScheduleUsageAlerts(env)) {
    log("[usage-alerts] OFF (set USAGE_ALERTS_CRON_ENABLED=true to enable)");
    return false;
  }
  if (started) return true;
  started = true;
  cron.schedule(
    USAGE_ALERT_CRON,
    async () => {
      const run = await runUsageAlerts();
      if (run.summary && (run.summary.sent > 0 || run.summary.failed > 0)) log(`[usage-alerts] ${JSON.stringify(run.summary)}`);
    },
    { timezone: USAGE_ALERT_TIMEZONE },
  );
  log(`[usage-alerts] ON (hourly at :05 ${USAGE_ALERT_TIMEZONE})`);
  return true;
}
