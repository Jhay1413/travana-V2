// The timing of the daily scheduled sweep (quote follow-up, welcome home, birthday wishes). Pure, so
// every rule is unit tested without a clock, a database or cron. Modelled on sms/sms.schedule.ts.

/** Daily at 09:00 in the timezone below (so it follows UK summer/winter time). */
export const AUTO_MESSAGE_SWEEP_CRON = "0 9 * * *";
export const AUTO_MESSAGE_SWEEP_TIMEZONE = "Europe/London";
export const AUTO_MESSAGE_SWEEP_HOUR_UK = 9;
/** Arbitrary constant naming this job's Postgres advisory lock; different from the departure sweep's (7_319_042). */
export const AUTO_MESSAGE_SWEEP_LOCK_KEY = 7_319_043;

/**
 * Real messages go to real clients, so the cron is only scheduled in production: a developer machine pointed at the
 * live database never sends. Which messages go out is decided by each agency's switches on the Messages page.
 */
export function shouldScheduleAutoMessageSweep(env: Record<string, string | undefined>): boolean {
  return env.NODE_ENV === "production";
}
