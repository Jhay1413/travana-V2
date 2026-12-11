import cron from "node-cron";
import { smsRepository } from "../../sms/sms.repository";
import "./scheduled-messages.register";
import { runScheduledSweep } from "./scheduled-messages.service";
import {
  AUTO_MESSAGE_SWEEP_CRON,
  AUTO_MESSAGE_SWEEP_LOCK_KEY,
  AUTO_MESSAGE_SWEEP_TIMEZONE,
  shouldScheduleAutoMessageSweep,
} from "./scheduled-messages.schedule";
import { emptySummary, type ScheduledSweepSummary } from "./scheduled-messages.types";

/**
 * One run of the 09:00 UK sweep (quote follow-up, welcome home, birthday wishes). This is also the hook an end-to-end
 * test calls: pass the clock to simulate. Only messages an agency has switched on are sent. Only one server instance
 * sweeps at a time (its own advisory lock, separate from the departure sweep's). Never throws.
 */
export async function runScheduledMessageSweep(now: Date = new Date()): Promise<ScheduledSweepSummary> {
  const summary = emptySummary();
  try {
    const outcome = await smsRepository.runWithAdvisoryLock(AUTO_MESSAGE_SWEEP_LOCK_KEY, async (lock) => {
      if (!lock.isHeld()) return emptySummary();
      return runScheduledSweep(now);
    });
    if (!outcome.acquired) return { ...summary, lockAcquired: false };
    return outcome.result;
  } catch (err) {
    console.error("[auto-messages/scheduled] sweep failed:", err);
    return summary;
  }
}

/**
 * Starts the 09:00 UK daily sweep in production only, and logs which way it went. Outside production it is not
 * scheduled, so a non-production machine never messages real clients. Which messages go out is decided by each
 * agency's switches on the Messages page.
 */
export function startScheduledMessageScheduler(
  env: Record<string, string | undefined> = process.env,
  log: (message: string) => void = console.log,
): boolean {
  if (!shouldScheduleAutoMessageSweep(env)) {
    log("[auto-messages/scheduled] sweep is not scheduled outside production");
    return false;
  }
  cron.schedule(
    AUTO_MESSAGE_SWEEP_CRON,
    async () => {
      const summary = await runScheduledMessageSweep(new Date());
      log(`[auto-messages/scheduled] ${JSON.stringify(summary)}`);
    },
    { timezone: AUTO_MESSAGE_SWEEP_TIMEZONE },
  );
  log(`[auto-messages/scheduled] sweep is scheduled (daily 09:00 ${AUTO_MESSAGE_SWEEP_TIMEZONE})`);
  return true;
}
