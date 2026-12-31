import type { BalanceFilter, BalanceStatus, BalanceSummary, ReminderStage } from "../types";
import { formatPence } from "./money";
import { pluralise } from "./text";

export interface StatusMeta {
  label: string;
  bg: string;
  fg: string;
  dot: string;
}

/** Pill and dot colours per status, as in the design. */
export const STATUS_META: Record<BalanceStatus, StatusMeta> = {
  overdue: { label: "Overdue", bg: "#FEE2E2", fg: "#B91C1C", dot: "#B91C1C" },
  week: { label: "Due this week", bg: "#FEF3C7", fg: "#92400E", dot: "#F59E0B" },
  month: { label: "Due within a month", bg: "#DBEAFE", fg: "#1D4ED8", dot: "#3B82F6" },
  later: { label: "Due later", bg: "#F1F4F8", fg: "#4B5563", dot: "#94A3B8" },
  paid: { label: "Paid in full", bg: "#D1FAE5", fg: "#047857", dot: "#10B981" },
  no_total: { label: "No price set", bg: "#F1F4F8", fg: "#4B5563", dot: "#94A3B8" },
};

/** A booking that still owes money (so it can be chased and paid against). */
export function isOwing(status: BalanceStatus): boolean {
  return status === "overdue" || status === "week" || status === "month" || status === "later";
}

export type BucketKey = "overdue" | "week" | "month" | "later";
export const BUCKET_KEYS: readonly BucketKey[] = ["overdue", "week", "month", "later"];
/** The buckets whose tile filters the list; "Due later" is a figure only. */
export type FilterBucketKey = Exclude<BucketKey, "later">;

export interface BucketTile {
  key: BucketKey;
  /** The list filter the tile toggles; null for a plain figure. */
  filter: FilterBucketKey | null;
  label: string;
  value: string;
  sub: string;
  subColor: string;
  dot: string;
  pressed: boolean;
}

/** The four bucket tiles: money, booking count and (overdue only) how many travel within 2 weeks. */
export function bucketTiles(summary: BalanceSummary, filter: BalanceFilter): BucketTile[] {
  return BUCKET_KEYS.map((key) => {
    const b = summary.buckets[key];
    const soon = key === "overdue" ? summary.buckets.overdue.travelWithin14 : 0;
    const sub = b.count > 0 ? `${pluralise(b.count, "booking")}${soon > 0 ? ` · ${soon} travel within 2 weeks` : ""}` : "None";
    return {
      key,
      filter: key === "later" ? null : key,
      label: STATUS_META[key].label,
      value: formatPence(b.pence),
      sub,
      subColor: key === "overdue" && b.count > 0 ? "#B91C1C" : "#4B5563",
      dot: STATUS_META[key].dot,
      pressed: filter === key,
    };
  });
}

/** The chip the page opens on ("Within a month"). The shared DEFAULT_BALANCE_FILTER stays the API's default. */
export const OPENING_BALANCE_FILTER: BalanceFilter = "month";

/** Pressing the active tile clears it back to "Balances due". */
export function toggleBucket(current: BalanceFilter, key: FilterBucketKey): BalanceFilter {
  return current === key ? "due" : key;
}

export interface FilterChip {
  value: BalanceFilter;
  label: string;
  pressed: boolean;
}

/** The six filter chips with their counts over the whole scope. */
export function filterChips(summary: BalanceSummary, filter: BalanceFilter): FilterChip[] {
  const { overdue, week, month } = summary.buckets;
  const defs: Array<[BalanceFilter, string, number]> = [
    ["due", "Balances due", overdue.count + week.count + month.count],
    ["overdue", "Overdue", overdue.count],
    ["week", "This week", week.count],
    ["month", "Within a month", month.count],
    // The server's "all" list holds the owing bookings and the ones with no price set.
    ["all", "All owing", summary.owingCount + summary.noTotalCount],
    ["paid", "Paid in full", summary.paidInFullCount],
  ];
  return defs.map(([value, name, count]) => ({ value, label: `${name} ${count}`, pressed: filter === value }));
}

/** Agents for the dropdown, sorted by name. */
export function agentOptions(agents: BalanceSummary["agents"]): BalanceSummary["agents"] {
  return [...agents].sort((a, b) => a.name.localeCompare(b.name));
}

export function listTitle(filter: BalanceFilter): string {
  if (filter === "due") return "Balances due";
  if (filter === "all") return "Every balance still owing";
  return filter === "paid" ? STATUS_META.paid.label : STATUS_META[filter].label;
}

/** `narrowed`: dates, an agent or a search are applied, so an empty list says nothing about what is owed. */
export function emptyText(filter: BalanceFilter, narrowed = false): string {
  if (narrowed) return "No balances match those filters.";
  return filter === "paid" ? "Nothing paid in full yet." : "Nothing to chase here.";
}

export const STAGE_LABELS: Record<ReminderStage, string> = { 1: "1st reminder", 2: "2nd reminder", 3: "Final reminder" };
/** Button colours by stage: green, amber, red. */
export const STAGE_COLORS: Record<ReminderStage, { bg: string; fg: string }> = {
  1: { bg: "#047857", fg: "#FFFFFF" },
  2: { bg: "#F59E0B", fg: "#1F2D44" },
  3: { bg: "#B91C1C", fg: "#FFFFFF" },
};

export interface ChaseButton {
  /** The stage the button sends; null once all three have gone. */
  stage: ReminderStage | null;
  done: boolean;
  label: string;
  bg: string;
  fg: string;
}

/** "Send 1st reminder" in the stage's colour; "Final reminder sent" (red outline, disabled) after the third. */
export function chaseButton(nextStage: ReminderStage | null): ChaseButton {
  if (nextStage === null) return { stage: null, done: true, label: "Final reminder sent", bg: "#FEF2F2", fg: "#B91C1C" };
  const c = STAGE_COLORS[nextStage];
  const name = STAGE_LABELS[nextStage];
  return { stage: nextStage, done: false, label: `Send ${name.charAt(0).toLowerCase()}${name.slice(1)}`, bg: c.bg, fg: c.fg };
}

export interface BulkButton {
  label: string;
  disabled: boolean;
  confirming: boolean;
}

/** The hero button: first press asks, second press ("Yes, send N reminders") sends. */
export function bulkButton(counts: { eligible: number; willSend: number }, confirming: boolean): BulkButton {
  const { eligible, willSend } = counts;
  if (willSend <= 0) return { label: "Every overdue client has had their final reminder", disabled: true, confirming: false };
  if (confirming) {
    // One press sends at most the server's cap; the rest wait for the next press.
    const label = eligible > willSend ? `Yes, send to the first ${willSend} of ${eligible}` : `Yes, send ${pluralise(willSend, "reminder")}`;
    return { label, disabled: false, confirming: true };
  }
  return { label: `Send next reminder to every overdue client (${willSend})`, disabled: false, confirming: false };
}

/** "across 12 bookings · £4,200 of it overdue" / "· nothing overdue". */
export function heroSub(summary: BalanceSummary): string {
  const overdue = summary.overdueCount > 0 ? `${formatPence(summary.overduePence)} of it overdue` : "nothing overdue";
  return `across ${pluralise(summary.owingCount, "booking")} · ${overdue}`;
}

export function collectedText(summary: BalanceSummary): string {
  return `${formatPence(summary.collectedThisMonthPence)} collected so far in ${summary.monthLabel}`;
}
