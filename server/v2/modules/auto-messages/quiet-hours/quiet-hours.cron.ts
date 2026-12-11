import cron from "node-cron";
import { runQuietHoursRelease } from "./quiet-hours.release";
import { QUIET_TIMEZONE } from "./quiet-hours.window";

/**
 * 08:00 UK every day releases the messages held overnight. The later hourly runs (09:00 to 20:00) are a safety net for a
 * server that was down at 08:00: they only pick up rows already due, so they are harmless when there is nothing held.
 * Always registered: with quiet hours off nothing is ever held, so a run finds no rows and does nothing.
 */
export const QUIET_HOURS_RELEASE_CRON = "0 8-20 * * *";

let started = false;

/** Starts the release job once per process; a second call (two boot files in one process) does nothing. */
export function startQuietHoursReleaseScheduler(log: (message: string) => void = console.log): void {
  if (started) return;
  started = true;
  cron.schedule(
    QUIET_HOURS_RELEASE_CRON,
    async () => {
      const summary = await runQuietHoursRelease();
      if (summary.released > 0 || summary.cancelled > 0 || summary.failed > 0) log(`[quiet-hours] release: ${JSON.stringify(summary)}`);
    },
    { timezone: QUIET_TIMEZONE },
  );
  log(`[quiet-hours] release job scheduled (08:00 ${QUIET_TIMEZONE}, then hourly to 20:00 as a safety net)`);
}
