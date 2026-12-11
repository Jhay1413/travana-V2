import {
  EMPTY_TRIP_FILTERS,
  TRIP_LIMITS,
  type TripFilters,
  type TripSavedView,
} from "@shared/trip-explorer/trip-explorer.contract";
import { sameFilters } from "./trip-query";

export interface ViewPreset {
  id: string;
  label: string;
  filters: TripFilters;
}

/** Shown before the user's own views. Built only from stored statuses (nothing inferred). */
export const VIEW_PRESETS: ViewPreset[] = [
  { id: "all", label: "All", filters: EMPTY_TRIP_FILTERS },
  { id: "dep30", label: "Departing in 30 days", filters: { ...EMPTY_TRIP_FILTERS, kind: "booking", travel: "next30" } },
  { id: "week", label: "Created this week", filters: { ...EMPTY_TRIP_FILTERS, created: "last7" } },
  { id: "high", label: "High value £5k+", filters: { ...EMPTY_TRIP_FILTERS, priceMin: 5000 } },
  { id: "open", label: "Open quotes", filters: { ...EMPTY_TRIP_FILTERS, kind: "quote", statuses: ["quote:quoted", "quote:in_play"] } },
];

/** "My view N": the first number above the count that no view uses yet, trimmed to the name limit. */
export function nextViewName(existing: readonly string[]): string {
  const taken = new Set(existing.map((n) => n.trim().toLowerCase()));
  let n = existing.length + 1;
  while (taken.has(`my view ${n}`)) n += 1;
  return `My view ${n}`.slice(0, TRIP_LIMITS.savedViewNameMax);
}

export function atViewLimit(views: readonly TripSavedView[]): boolean {
  return views.length >= TRIP_LIMITS.savedViewsMax;
}

/** The id of the preset or saved view the current filters equal, or null when they are a custom mix. */
export function activeViewId(filters: TripFilters, views: readonly TripSavedView[]): string | null {
  const preset = VIEW_PRESETS.find((p) => sameFilters(p.filters, filters));
  if (preset) return preset.id;
  const saved = views.find((v) => sameFilters(v.filters, filters));
  return saved ? saved.id : null;
}
