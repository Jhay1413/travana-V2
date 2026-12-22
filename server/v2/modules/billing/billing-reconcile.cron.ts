import cron from "node-cron";
import { smsRepository } from "../sms/sms.repository";
import { billingReconcileService, type ReconcileSummary } from "./billing-reconcile.service";

/** Arbitrary constant naming this job's Postgres advisory lock; different from the other jobs' keys (7_319_042 to 7_319_046). */
export const BILLING_RECONCILE_LOCK_KEY = 7_319_050;

/** 02:15 UK every day: quiet time, between the nightly purges. */
export const BILLING_RECONCILE_CRON = "15 2 * * *";
export const BILLING_RECONCILE_TIMEZONE = "Europe/London";

/** The job is OFF unless this is exactly "true" (it talks to Stripe and can unlock or lock agencies). */
export function shouldScheduleBillingReconcile(env: Record<string, string | undefined>): boolean {
  return env.BILLING_RECONCILE_CRON_ENABLED === "true";
}

export interface ReconcileRun {
  /** False when another server instance held the lock, so this run did nothing. */
  lockAcquired: boolean;
  summary: ReconcileSummary | null;
}

/** One reconcile pass under a cross-instance advisory lock. Never throws. */
export async function runBillingReconcile(now: Date = new Date()): Promise<ReconcileRun> {
  try {
    const outcome = await smsRepository.runWithAdvisoryLock(BILLING_RECONCILE_LOCK_KEY, () => billingReconcileService.run(now));
    return outcome.acquired ? { lockAcquired: true, summary: outcome.result } : { lockAcquired: false, summary: null };
  } catch (err) {
    console.error("[billing-reconcile] run failed:", err);
    return { lockAcquired: true, summary: null };
  }
}

let started = false;

/** Starts the nightly reconcile once per process; returns whether it was scheduled. */
export function startBillingReconcileScheduler(
  env: Record<string, string | undefined> = process.env,
  log: (message: string) => void = console.log,
): boolean {
  if (!shouldScheduleBillingReconcile(env)) {
    log("[billing-reconcile] not scheduled (BILLING_RECONCILE_CRON_ENABLED is not \"true\")");
    return false;
  }
  if (started) return true;
  started = true;
  cron.schedule(
    BILLING_RECONCILE_CRON,
    async () => {
      const run = await runBillingReconcile();
      if (run.summary) log(`[billing-reconcile] ${JSON.stringify(run.summary)}`);
    },
    { timezone: BILLING_RECONCILE_TIMEZONE },
  );
  log(`[billing-reconcile] scheduled (daily 02:15 ${BILLING_RECONCILE_TIMEZONE})`);
  return true;
}
