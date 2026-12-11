import type { DispatchInput, DispatchResult } from "../../customer-messaging/customer-messaging.types";
import { dispatchCustomerMessage } from "../../customer-messaging/customer-messaging.service";
import { smsRepository } from "../../sms/sms.repository";
import { quietHoursRepository } from "./quiet-hours.repository";
import type { DueHeldRow, ReleaseSummary } from "./quiet-hours.types";

// The 08:00 release: every held message whose time has come goes back through the NORMAL dispatch path, with a flag that
// skips only the quiet-hours check, so the switch, opt-out, homeworker, suspended-agency, duplicate and template checks all
// run again against today's data. Each row is processed at most once: its status moves held -> released (or cancelled) in
// one atomic statement BEFORE anything is sent, and only the caller whose statement changed the row goes on to send.

/** Arbitrary constant naming this job's Postgres advisory lock (shared by every server instance). */
export const QUIET_HOURS_RELEASE_LOCK_KEY = 7_319_044;
const BATCH = 100;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MAX_ROWS_PER_RUN = 2000;

/** The dispatch to run for a row, or null when its stored payload is not usable (the row is cancelled). */
export function toDispatchInput(row: DueHeldRow): DispatchInput | null {
  const p = row.payload;
  if (typeof p !== "object" || p === null) return null;
  const { orgId, clientId, purpose, triggerSource, channel, actorId, context } = p as Record<string, unknown>;
  if (orgId !== row.orgId || typeof clientId !== "string" || clientId !== row.clientId) return null;
  if (typeof purpose !== "string" || purpose !== row.purpose || typeof triggerSource !== "string") return null;
  const ctx = typeof context === "object" && context !== null ? (context as Record<string, unknown>) : {};
  if (ctx.bookingId !== undefined && !(typeof ctx.bookingId === "string" && UUID.test(ctx.bookingId))) return null;
  const bookingId = typeof ctx.bookingId === "string" ? ctx.bookingId : undefined;
  const triggerDaysBefore = typeof ctx.triggerDaysBefore === "number" ? ctx.triggerDaysBefore : undefined;
  return {
    orgId: row.orgId,
    clientId,
    // The stored purpose was a valid dispatch purpose when it was held.
    purpose: purpose as DispatchInput["purpose"],
    triggerSource,
    ...(channel === "whatsapp" || channel === "sms" ? { channel } : {}),
    ...(typeof actorId === "string" ? { actorId } : {}),
    context: { ...(bookingId ? { bookingId } : {}), ...(triggerDaysBefore !== undefined ? { triggerDaysBefore } : {}) },
    bypassQuietHours: true,
  };
}

export interface ReleaseDeps {
  dispatch: (input: DispatchInput) => Promise<DispatchResult>;
}

async function releaseDue(now: Date, deps: ReleaseDeps, isHeld: () => boolean): Promise<Omit<ReleaseSummary, "lockAcquired">> {
  const summary = { released: 0, cancelled: 0, failed: 0 };
  const seen = new Set<string>();
  while (seen.size < MAX_ROWS_PER_RUN) {
    const rows = (await quietHoursRepository.listDue(now, BATCH)).filter((r) => !seen.has(r.id));
    if (rows.length === 0) break;
    for (const row of rows) {
      // The lock lives on one connection; if it dropped another instance may now be releasing, so stop.
      if (!isHeld()) {
        console.error("[quiet-hours] release stopped: the advisory lock connection was lost");
        return summary;
      }
      seen.add(row.id);
      try {
        const input = toDispatchInput(row);
        const qualifies = input !== null && (await quietHoursRepository.stillQualifies({ orgId: row.orgId, clientId: input.clientId, bookingId: input.context.bookingId }));
        if (!input || !qualifies) {
          if (await quietHoursRepository.transition(row.id, "cancelled")) summary.cancelled += 1;
          continue;
        }
        // The claim: only the caller that moves the row held -> released may send it.
        if (!(await quietHoursRepository.transition(row.id, "released"))) continue;
        summary.released += 1;
        await deps.dispatch(input);
      } catch (err) {
        summary.failed += 1;
        console.error(`[quiet-hours] could not release held message ${row.id}:`, err);
      }
    }
  }
  return summary;
}

/**
 * Releases every held message due at `now`. One server instance at a time (advisory lock). Never throws. `deps` lets a
 * test (or an e2e driver) pass its own clock and dispatch.
 */
export async function runQuietHoursRelease(now: Date = new Date(), deps: ReleaseDeps = { dispatch: dispatchCustomerMessage }): Promise<ReleaseSummary> {
  const summary: ReleaseSummary = { lockAcquired: true, released: 0, cancelled: 0, failed: 0 };
  try {
    const outcome = await smsRepository.runWithAdvisoryLock(QUIET_HOURS_RELEASE_LOCK_KEY, async (lock) => {
      Object.assign(summary, await releaseDue(now, deps, lock.isHeld));
    });
    if (!outcome.acquired) summary.lockAcquired = false;
  } catch (err) {
    console.error("[quiet-hours] release failed:", err);
  }
  return summary;
}
