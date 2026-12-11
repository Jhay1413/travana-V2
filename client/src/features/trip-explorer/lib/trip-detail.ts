import type { TripRow } from "@shared/trip-explorer/trip-explorer.contract";

/**
 * The row the detail panel shows: the live copy from the lists on screen when it is still there (so a reassign shows the
 * new agent), otherwise the snapshot taken when it was opened.
 */
export function liveDetailRow(snapshot: TripRow | null, lists: ReadonlyArray<readonly TripRow[] | undefined>): TripRow | null {
  if (!snapshot) return null;
  for (const list of lists) {
    const found = list?.find((row) => row.id === snapshot.id);
    if (found) return found;
  }
  return snapshot;
}
