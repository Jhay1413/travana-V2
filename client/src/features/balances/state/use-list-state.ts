import { useCallback, useEffect, useState } from "react";

/** The value, once it has stopped changing for `ms`. */
export function useDebouncedValue(value: string, ms: number): string {
  const [settled, setSettled] = useState(value);
  useEffect(() => {
    const id = window.setTimeout(() => setSettled(value), ms);
    return () => window.clearTimeout(id);
  }, [value, ms]);
  return settled;
}

/** The page number of a list, back on page 1 whenever `filterKey` changes (derived, so no request goes out for the old page). */
export function usePageFor(filterKey: string): readonly [number, (page: number) => void] {
  const [state, setState] = useState({ key: filterKey, page: 1 });
  if (state.key !== filterKey) setState({ key: filterKey, page: 1 });
  const page = state.key === filterKey ? state.page : 1;
  const setPage = useCallback((next: number) => setState({ key: filterKey, page: next }), [filterKey]);
  return [page, setPage] as const;
}
