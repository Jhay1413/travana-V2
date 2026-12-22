import cron from "node-cron";
import { smsRepository } from "../sms/sms.repository";
import { grokRoutinePlatformService } from "../grok-routine/grok-routine-platform.service";
import type { WebhookSender } from "../grok-routine/grok-routine.types";

/** Arbitrary constant naming this job's Postgres advisory lock (7_319_061 is the daily iSell dispatch). */
export const ISELL_PLATFORM_WAKE_LOCK_KEY = 7_319_062;

export const ISELL_PLATFORM_WAKE_ENV_VAR = "ISELL_PLATFORM_WAKE_ENABLED";
/** Every 2 minutes: the length of the manual-wake debounce, so a queued press waits at most one more tick. */
export const ISELL_PLATFORM_WAKE_CRON = "*/2 * * * *";

/**
 * On in production unless the variable says "false"; off everywhere else unless it says "true". It calls the platform Grok
 * routine, so the e2e safety guard refuses to start a test server that has the variable set at all.
 */
export function isPlatformWakeEnabled(env: Record<string, string | undefined>): boolean {
  const value = env[ISELL_PLATFORM_WAKE_ENV_VAR];
  if (value === "true") return true;
  if (value === "false") return false;
  return env.NODE_ENV === "production";
}

/**
 * The trailing edge of the "Check iSell now" debounce. A press inside the 2-minute window is queued (nothing was sent and
 * nothing was counted), so this sweep wakes the platform bot once the window is over, when an open platform request exists
 * that was created or refreshed after the bot was last woken. Only one server instance sweeps at a time; never throws.
 */
export async function runPlatformWakeSweep(now: Date = new Date(), sender?: WebhookSender): Promise<{ lockAcquired: boolean; result: string }> {
  let result = "idle";
  try {
    const outcome = await smsRepository.runWithAdvisoryLock(ISELL_PLATFORM_WAKE_LOCK_KEY, async () => {
      result = await grokRoutinePlatformService.wakeIfWaiting(sender, now);
    });
    return { lockAcquired: outcome.acquired, result };
  } catch (err) {
    console.error("[isell-check] platform wake sweep failed:", err instanceof Error ? err.message : "unknown error");
    return { lockAcquired: true, result: "failed" };
  }
}

/** Starts the 2-minute sweep when enabled (see isPlatformWakeEnabled) and logs which way it went. */
export function startIsellPlatformWakeScheduler(env: Record<string, string | undefined> = process.env, log: (message: string) => void = console.log): boolean {
  if (!isPlatformWakeEnabled(env)) {
    log(`[isell-check] platform wake sweep is OFF (set ${ISELL_PLATFORM_WAKE_ENV_VAR}=true to enable; on by default in production)`);
    return false;
  }
  cron.schedule(ISELL_PLATFORM_WAKE_CRON, () => {
    void runPlatformWakeSweep();
  });
  log("[isell-check] platform wake sweep is ON (every 2 minutes)");
  return true;
}
