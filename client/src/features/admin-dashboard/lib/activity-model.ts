import type { ActivityPeriod, TeamActivityRow } from "../types";

export type ActivityKey = "enquiries" | "quotesSent" | "followUpsDone" | "bookings" | "conversion";

export const ACTIVITY_COLUMNS: Array<{ key: ActivityKey; label: string }> = [
  { key: "enquiries", label: "Enquiries" },
  { key: "quotesSent", label: "Quotes sent" },
  { key: "followUpsDone", label: "Follow-ups done" },
  { key: "bookings", label: "Bookings" },
  { key: "conversion", label: "Conversion" },
];

/** Reply times are not recorded yet (owner decision): the column and the call-out say so instead of showing figures. */
export const RESPONSE_TIME_HEADER = "Avg. response time";
export const RESPONSE_TIME_CELL = "Coming soon";
export const REPLY_TIMES_NOTE = "Reply times: coming soon";

export const ACTIVITY_PERIODS: Array<{ value: ActivityPeriod; label: string }> = [
  { value: "today", label: "Today" },
  { value: "week", label: "This week" },
  { value: "month", label: "This month" },
];

export const DEFAULT_ACTIVITY_SORT: ActivityKey = "bookings";

const PERIOD_NAME: Record<ActivityPeriod, string> = { today: "today", week: "this week", month: "this month" };

export function periodName(period: ActivityPeriod): string {
  return PERIOD_NAME[period];
}

export function columnLabel(key: ActivityKey): string {
  return ACTIVITY_COLUMNS.find((c) => c.key === key)?.label ?? "";
}

/** Descending by the chosen column; ties by name so the order is stable. */
export function sortActivityRows(rows: TeamActivityRow[], key: ActivityKey): TeamActivityRow[] {
  return [...rows].sort((a, b) => b[key] - a[key] || a.name.localeCompare(b.name));
}

export function activitySubtitle(period: ActivityPeriod, key: ActivityKey): string {
  return `Everyone, ${periodName(period)} · sorted by ${columnLabel(key).toLowerCase()}`;
}

export function activityValueText(key: ActivityKey, value: number): string {
  return key === "conversion" ? `${Math.round(value * 100)}%` : String(value);
}

/** Per-column maximum, used for the comparison bars (never 0). */
export function columnMax(rows: TeamActivityRow[], key: ActivityKey): number {
  return Math.max(0, ...rows.map((r) => r[key])) || 1;
}

/** The best figure in a column is highlighted, but not when the best is 0. */
export function isBestCell(rows: TeamActivityRow[], key: ActivityKey, value: number): boolean {
  const best = Math.max(0, ...rows.map((r) => r[key]));
  return best > 0 && value === best;
}

/** Bar width percent: relative to the column best, never under 4. */
export function barWidthPct(value: number, max: number): number {
  return Math.max(4, Math.round((value / max) * 100));
}

export function ariaSortFor(active: boolean): "descending" | "none" {
  return active ? "descending" : "none";
}

export interface ActivityNote {
  key: "best-conversion" | "most-follow-ups";
  title: string;
  text: string;
  tone: "green" | "blue";
}

/** "Best conversion" and "Most follow-ups"; a note is hidden when its figure is 0. */
export function buildActivityNotes(rows: TeamActivityRow[], period: ActivityPeriod): ActivityNote[] {
  const when = periodName(period);
  const notes: ActivityNote[] = [];
  const topBy = (key: ActivityKey) => sortActivityRows(rows, key)[0];

  const byConv = topBy("conversion");
  if (byConv && byConv.conversion > 0) {
    notes.push({
      key: "best-conversion",
      title: "Best conversion",
      text: `${byConv.name} turns ${Math.round(byConv.conversion * 100)}% of quotes into bookings ${when}.`,
      tone: "green",
    });
  }
  const busy = topBy("followUpsDone");
  if (busy && busy.followUpsDone > 0) {
    notes.push({
      key: "most-follow-ups",
      title: "Most follow-ups",
      text: `${busy.name} did ${busy.followUpsDone} ${busy.followUpsDone === 1 ? "follow-up" : "follow-ups"} ${when}.`,
      tone: "blue",
    });
  }
  return notes;
}

/** Wide-screen columns for the notes grid: two notes fill two columns, so no empty third slot. */
export function notesColumns(count: number): 1 | 2 | 3 {
  return count >= 3 ? 3 : count === 2 ? 2 : 1;
}
