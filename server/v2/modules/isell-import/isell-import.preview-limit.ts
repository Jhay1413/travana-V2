import { ISELL_IMPORT_LIMITS } from "@shared/isell-import/isell-import.contract";

// "Fill from iSell" writes no import row, so its rate limit is counted here: the same 20 reads per agency per 10 minutes the
// import uses, in this process (like the reader guard's back-off). A runaway client can never hammer iSell for an agency.

const reads = new Map<string, number[]>();

/** Counts one preview read for the agency; false when the agency is over the limit (the read must not happen). */
export function takePreviewSlot(orgId: string, now: Date): boolean {
  const since = now.getTime() - ISELL_IMPORT_LIMITS.windowMinutes * 60_000;
  const recent = (reads.get(orgId) ?? []).filter((t) => t > since);
  if (recent.length >= ISELL_IMPORT_LIMITS.perWindow) {
    reads.set(orgId, recent);
    return false;
  }
  recent.push(now.getTime());
  reads.set(orgId, recent);
  return true;
}

export function resetPreviewLimit(): void {
  reads.clear();
}
