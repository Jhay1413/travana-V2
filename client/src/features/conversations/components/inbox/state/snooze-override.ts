import type { Conversation } from "../../../types";

/** The slice of an overlay entry the release rule needs. */
export interface SnoozeOverrideEntry {
  snoozed?: boolean;
  /** True once the snooze/unsnooze request succeeded (it is not released before that). */
  snoozeSettled?: boolean;
}

/**
 * Ids whose optimistic snoozed override can be dropped because the server list
 * now agrees with it. Never driven by "an invalidate promise resolved": a newer
 * invalidate cancels the in-flight fetch, so that promise can resolve while the
 * cache still holds the pre-action list, which flashed the row back.
 *
 * An override is released only once the request succeeded AND `serverItems`
 * (the list data before the overlay) either no longer holds the conversation, or
 * holds it in the state the override asked for (snoozed/closed for "done" and
 * snooze; not snoozed for unsnooze). A stale list that still shows it as open
 * therefore keeps the override. Reopening (an unsnooze replaces the override)
 * and a later inbound message (the server then reports it open, and the
 * override is long gone) cannot leak it: the entry is released the moment the
 * server agrees. A failed request is cleared separately by the caller.
 */
export function releasableSnoozeOverrides(
  overlay: Readonly<Record<string, SnoozeOverrideEntry>>,
  serverItems: readonly Pick<Conversation, "id" | "snoozed" | "status">[],
): string[] {
  const byId = new Map(serverItems.map((c) => [c.id, c]));
  const out: string[] = [];
  for (const [id, entry] of Object.entries(overlay)) {
    if (entry.snoozed === undefined || !entry.snoozeSettled) continue;
    const server = byId.get(id);
    if (!server) {
      out.push(id);
      continue;
    }
    const agrees = entry.snoozed ? server.snoozed || server.status !== "open" : !server.snoozed;
    if (agrees) out.push(id);
  }
  return out;
}

/** The row to select after `removedId` leaves the list: the next one, else the previous, else none. */
export function nextRowIdAfter(rowIds: readonly string[], removedId: string): string | null {
  const i = rowIds.indexOf(removedId);
  if (i === -1) return null;
  return rowIds[i + 1] ?? rowIds[i - 1] ?? null;
}

/** Drops the snoozed override (and its settled flag) from one overlay entry, keeping everything else. Used on failure and on release. */
export function withoutSnoozeOverride<T extends SnoozeOverrideEntry>(
  overlay: Record<string, T>,
  id: string,
): Record<string, T> {
  const cur = overlay[id];
  if (!cur || cur.snoozed === undefined) return overlay;
  const { snoozed: _snoozed, snoozeSettled: _settled, ...rest } = cur;
  return { ...overlay, [id]: rest as unknown as T };
}
