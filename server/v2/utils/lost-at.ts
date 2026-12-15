import { sql, type AnyColumn, type SQL } from "drizzle-orm";

/**
 * The `lost_at` part of an update to an enquiry, quote or booking row.
 *
 * - The write sets the status to the LOST value: lost_at becomes now(), but only when the row was not
 *   already LOST (a re-save of a lost row never moves the time; a legacy lost row keeps its null).
 *   The CASE reads the row's old status, because every right-hand side of an UPDATE sees the old row.
 * - The write sets any other status: lost_at is cleared.
 * - The write does not touch the status: no change.
 *
 * Spread the result into `.set({ ...data, ...lostAtPatch(...) })`.
 */
export function lostAtPatch(
  statusColumn: AnyColumn,
  lostAtColumn: AnyColumn,
  lostValue: string,
  nextStatus: unknown,
): { lost_at?: SQL | null } {
  if (nextStatus === undefined) return {};
  if (nextStatus === lostValue) {
    return {
      lost_at: sql`CASE WHEN ${statusColumn}::text IS DISTINCT FROM ${lostValue} THEN now() ELSE ${lostAtColumn} END`,
    };
  }
  return { lost_at: null };
}
