import { DEFAULT_COLUMNS, isColumnKey, type TripColumnKey } from "./trip-columns";
import { TRIP_LAYOUTS, type TripLayout } from "../state/trip-reducer";

/** What a user keeps between visits: their layout, table columns and row density. */
export interface TripPrefs {
  layout: TripLayout;
  columns: TripColumnKey[];
  dense: boolean;
}

export const DEFAULT_PREFS: TripPrefs = { layout: "table", columns: DEFAULT_COLUMNS, dense: false };

export function prefsStorageKey(userId: string | null | undefined): string {
  return `trip-explorer.prefs.${userId ?? "anonymous"}`;
}

function isLayout(value: unknown): value is TripLayout {
  return typeof value === "string" && (TRIP_LAYOUTS as readonly string[]).includes(value);
}

/** Reads stored prefs, ignoring anything unknown or malformed. */
export function parsePrefs(raw: string | null): TripPrefs {
  if (!raw) return DEFAULT_PREFS;
  try {
    const value: unknown = JSON.parse(raw);
    if (typeof value !== "object" || value === null) return DEFAULT_PREFS;
    const record = value as Record<string, unknown>;
    const columns = Array.isArray(record.columns) ? record.columns.filter(isColumnKey) : DEFAULT_PREFS.columns;
    return {
      layout: isLayout(record.layout) ? record.layout : DEFAULT_PREFS.layout,
      columns: columns.length > 0 ? columns : DEFAULT_PREFS.columns,
      dense: record.dense === true,
    };
  } catch {
    return DEFAULT_PREFS;
  }
}

/** Prefs held for one storage key. */
export interface StoredPrefs {
  key: string;
  prefs: TripPrefs;
}

/**
 * The signed-in user can arrive after the first render, switching the storage key from "anonymous" to theirs: then their saved
 * layout, columns and density apply. A user with nothing saved yet keeps what was already chosen on screen.
 */
export function switchStoredPrefs(current: StoredPrefs, key: string, read: (key: string) => TripPrefs | null): StoredPrefs {
  if (current.key === key) return current;
  return { key, prefs: read(key) ?? current.prefs };
}

export function serialisePrefs(prefs: TripPrefs): string {
  return JSON.stringify(prefs);
}
