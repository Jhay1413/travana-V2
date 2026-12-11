import { TRIP_LIMITS } from "@shared/trip-explorer/trip-explorer.contract";

/** What the export endpoint says about the file it sent. */
export interface TripExportCounts {
  /** Data rows written, from the server; null when the header is missing. */
  rows: number | null;
  /** True when the server's row cap cut the result. */
  truncated: boolean;
}

/** Reads the server's row-count headers (axios may hand over strings or numbers). */
export function exportCounts(rows: unknown, truncated: unknown): TripExportCounts {
  const n = typeof rows === "string" || typeof rows === "number" ? Number(rows) : Number.NaN;
  return { rows: Number.isInteger(n) && n >= 0 ? n : null, truncated: String(truncated) === "1" };
}

/** "CSV with 12 rows downloaded." with the server's real count; the cap message when the cap cut the file. */
export function exportMessage(counts: TripExportCounts, fallbackRows: number): string {
  if (counts.truncated) return `CSV with the first ${TRIP_LIMITS.exportMaxRows.toLocaleString("en-GB")} rows downloaded.`;
  const n = counts.rows ?? fallbackRows;
  return `CSV with ${n} ${n === 1 ? "row" : "rows"} downloaded.`;
}
