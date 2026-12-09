import type { HistoryItem } from "../types";

export const HISTORY_MAX = 6;

const dateParts = (at: Date): Record<string, string> => {
  const out: Record<string, string> = {};
  for (const p of new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/London", weekday: "short", day: "numeric", month: "short", year: "numeric" }).formatToParts(at)) {
    if (p.type !== "literal") out[p.type] = p.value;
  }
  return out;
};

/** "Wed 2 Dec 2026" in London; empty when the date is not valid. */
export function londonShortDate(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const p = dateParts(d);
  return `${p.weekday} ${p.day} ${p.month} ${p.year}`;
}

/** "Thursday 10 December 2026" in London. */
export function londonLongDate(d: Date): string {
  const out: Record<string, string> = {};
  for (const p of new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/London", weekday: "long", day: "numeric", month: "long", year: "numeric" }).formatToParts(d)) {
    if (p.type !== "literal") out[p.type] = p.value;
  }
  return `${out.weekday} ${out.day} ${out.month} ${out.year}`;
}

/** Line 1, like "James Love: 2027 profit target set to £40,000". Degrades to "Targets updated" when details are missing. */
export function historyWhat(item: HistoryItem): string {
  const who = item.kind === "business" ? "Company" : item.entityName;
  if (item.action === "targets.homeworker.revert") {
    const what = item.year !== null ? `${item.year} profit target put back to their own figure` : "target put back to their own figure";
    return who ? `${who}: ${what}` : what[0].toUpperCase() + what.slice(1);
  }
  if (item.action === "targets.breakeven.set" && item.year !== null && item.total !== null) {
    const what = item.total > 0 ? `${item.year} break-even set to £${item.total.toLocaleString("en-GB")}` : `${item.year} break-even removed`;
    return who ? `${who}: ${what}` : what[0].toUpperCase() + what.slice(1);
  }
  if (item.metric && item.year !== null && item.total !== null) {
    const amount = item.metric === "bookings" ? String(item.total) : "£" + item.total.toLocaleString("en-GB");
    const shared = item.sharedBetween ? `, shared between ${item.sharedBetween} ${item.sharedBetween === 1 ? "person" : "people"}` : "";
    const what = `${item.year} ${item.metric} target set to ${amount}${shared}`;
    return who ? `${who}: ${what}` : what[0].toUpperCase() + what.slice(1);
  }
  return who ? `${who}: targets updated` : "Targets updated";
}

/** Line 2, like "Tina Hay · Wed 2 Dec 2026". */
export function historyWhen(item: HistoryItem): string {
  const date = londonShortDate(item.at);
  return date ? `${item.actorName} · ${date}` : item.actorName;
}

export const buildHistory = (items: readonly HistoryItem[]): Array<{ id: string; what: string; when: string }> =>
  items.slice(0, HISTORY_MAX).map((i) => ({ id: i.id, what: historyWhat(i), when: historyWhen(i) }));
