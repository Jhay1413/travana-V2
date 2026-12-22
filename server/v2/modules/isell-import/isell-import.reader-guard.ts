import { ISELL_READER_ERROR_ACTIONS, pauseReasonForReaderError, type IsellReaderErrorCode } from "@shared/isell-check/isell-reader.contract";
import type { IsellPauseReason } from "@shared/isell-check/isell-settings.contract";
import { IsellBlockedRequestError, isReaderError } from "../isell-reader/isell-reader.errors";
import { isellSettingsRepository } from "../isell-settings/isell-settings.repository";
import { isellSettingsService } from "../isell-settings/isell-settings.service";

// What an import does with a failed iSell read: exactly what the background worker does, so an import can never keep hitting an
// account iSell has refused or locked. A login problem pauses the agency (every later import and check is then refused with the
// pause message instead of logging in again); a rate limit leaves the agency alone for 10 minutes.

export const IMPORT_RATE_LIMIT_BACKOFF_MS = 10 * 60_000;

export interface GuardDeps {
  pause: (orgId: string, reason: IsellPauseReason) => Promise<void>;
  noteError: (orgId: string, code: string, now: Date) => Promise<void>;
}

const defaultDeps: GuardDeps = {
  pause: (orgId, reason) => isellSettingsService.pause(orgId, reason, { kind: "reader", userId: null }),
  noteError: async (orgId, code, now) => {
    await isellSettingsRepository.upsert(orgId, { lastErrorCode: code.slice(0, 24), lastErrorAt: now });
  },
};

/** Agencies iSell asked us to slow down for, until the time (in this process, like the worker's own). */
const backoffUntil = new Map<string, number>();

/** How long this agency must still be left alone, in ms (0 = not at all). */
export function backoffRemainingMs(orgId: string, now: Date): number {
  const until = backoffUntil.get(orgId);
  if (until === undefined) return 0;
  const left = until - now.getTime();
  if (left <= 0) {
    backoffUntil.delete(orgId);
    return 0;
  }
  return left;
}

export function resetReaderGuard(): void {
  backoffUntil.clear();
}

/** Applies the worker's action for this error. Never throws (a failed note must not hide the real error). */
export async function applyReaderErrorAction(orgId: string, err: unknown, now: Date, deps: GuardDeps = defaultDeps): Promise<void> {
  try {
    const blocked = err instanceof IsellBlockedRequestError;
    const code: IsellReaderErrorCode | null = isReaderError(err) ? err.code : blocked ? "site_changed" : null;
    if (!code) return;
    // After a good login a page that looks different is THIS booking's problem, not the agency's: only that import fails.
    if (code === "site_changed" && (blocked || (isReaderError(err) && err.phase === "page"))) return;
    const action = ISELL_READER_ERROR_ACTIONS[code];
    if (action === "pause") {
      await deps.noteError(orgId, code, now);
      const reason = pauseReasonForReaderError(code);
      if (reason) await deps.pause(orgId, reason);
    } else if (action === "back_off") {
      if (code === "rate_limited") backoffUntil.set(orgId, now.getTime() + IMPORT_RATE_LIMIT_BACKOFF_MS);
      await deps.noteError(orgId, code, now);
    }
  } catch (inner) {
    console.error("[isell-import] could not apply the reader error action:", inner instanceof Error ? inner.message : "error");
  }
}
