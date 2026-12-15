import { ACTIVITY_PAGE_SIZE, type ActivityCategory } from "@shared/activity-log/activity-log.contract";
import { addDaysToKey, londonDayKey } from "@/lib/london-day";

export type DatePreset = "today" | "last7";

export const DATE_PRESETS: ReadonlyArray<{ key: DatePreset; label: string }> = [
  { key: "today", label: "Today" },
  { key: "last7", label: "Last 7 days" },
];

export interface ActivityFilters {
  preset: DatePreset;
  category: ActivityCategory | "all";
  /** "" = everyone. */
  actorId: string;
  /** "" = every agency (Super Admin only). */
  orgId: string;
  q: string;
  page: number;
}

export const DEFAULT_ACTIVITY_FILTERS: ActivityFilters = { preset: "last7", category: "all", actorId: "", orgId: "", q: "", page: 1 };

/** UK calendar days (yyyy-mm-dd). "Last 7 days" is today and the 6 days before it, the whole retention window. */
export function presetRange(preset: DatePreset, now: Date = new Date()): { from: string; to: string } {
  const today = londonDayKey(now);
  return { from: preset === "today" ? today : addDaysToKey(today, -6), to: today };
}

export type ActivityParams = Record<string, string | number>;

/** The query the server reads; empty filters are left out. */
export function toActivityParams(filters: ActivityFilters, now: Date = new Date()): ActivityParams {
  const { from, to } = presetRange(filters.preset, now);
  const params: ActivityParams = { from, to, page: filters.page, pageSize: ACTIVITY_PAGE_SIZE };
  if (filters.category !== "all") params.category = filters.category;
  if (filters.actorId) params.actorId = filters.actorId;
  if (filters.orgId) params.orgId = filters.orgId;
  if (filters.q.trim()) params.q = filters.q.trim();
  return params;
}

/** Any filter other than the page changes which rows match, so the page goes back to 1. */
export function withFilter(filters: ActivityFilters, change: Partial<Omit<ActivityFilters, "page">>): ActivityFilters {
  return { ...filters, ...change, page: 1 };
}
