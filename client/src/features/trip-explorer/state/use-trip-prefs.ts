import { useCallback, useState } from "react";
import { DEFAULT_PREFS, parsePrefs, prefsStorageKey, serialisePrefs, switchStoredPrefs, type TripPrefs } from "../lib/trip-prefs";

/** What is stored under the key, or null when nothing is (or storage is unavailable). */
function readStored(key: string): TripPrefs | null {
  try {
    const raw = window.localStorage.getItem(key);
    return raw === null ? null : parsePrefs(raw);
  } catch {
    return null;
  }
}

/** Layout, columns and row density, remembered per user in localStorage. */
export function useTripPrefs(userId: string | null | undefined) {
  const key = prefsStorageKey(userId);
  const [stored, setStored] = useState(() => ({ key, prefs: readStored(key) ?? DEFAULT_PREFS }));

  // The signed-in user can arrive after the first render (key "anonymous" -> theirs): switch to their saved choices.
  const current = switchStoredPrefs(stored, key, readStored);
  if (current !== stored) setStored(current);

  const update = useCallback(
    (patch: Partial<TripPrefs>) => {
      setStored((prev) => {
        const next = { key: prev.key, prefs: { ...prev.prefs, ...patch } };
        try {
          window.localStorage.setItem(next.key, serialisePrefs(next.prefs));
        } catch {
          // Storage may be unavailable (private mode, quota): the choice just won't persist.
        }
        return next;
      });
    },
    [],
  );

  return { prefs: current.prefs, key: current.key, update };
}
