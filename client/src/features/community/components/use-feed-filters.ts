import { useCallback, useEffect, useRef, useState } from "react";
import { useLocation, useSearch } from "wouter";
import { filtersFromSearchChange, parseFeedFilters, serialiseFeedFilters, type FeedFilters } from "../lib/community-feed";

/**
 * The boards' filter state. The URL is the persisted copy: read on mount, mirrored with replace as filters change
 * (so Back doesn't step through every tweak), and followed when it changes from outside (Back / Forward, a menu
 * link). The search box is debounced (400ms) into the filters.
 */
export function useFeedFilters() {
  const [, setLocation] = useLocation();
  const search = useSearch();
  const [initial] = useState<FeedFilters>(() => parseFeedFilters(window.location.search));
  const [filters, setFilters] = useState<FeedFilters>(initial);
  const [searchInput, setSearchInput] = useState(initial.q);
  const filtersRef = useRef(filters);
  filtersRef.current = filters;

  useEffect(() => {
    const timer = setTimeout(() => {
      const q = searchInput.trim();
      setFilters((f) => (f.q === q ? f : { ...f, q }));
    }, 400);
    return () => clearTimeout(timer);
  }, [searchInput]);

  // Filters -> URL.
  useEffect(() => {
    const next = serialiseFeedFilters(filters);
    if (next === window.location.search.replace(/^[?]/, "")) return;
    setLocation(`${window.location.pathname}${next ? `?${next}` : ""}`, { replace: true });
  }, [filters, setLocation]);

  // URL -> filters, only when the URL asks for something other than what is showing (no ping-pong with the effect above).
  useEffect(() => {
    const changed = filtersFromSearchChange(search, filtersRef.current);
    if (!changed) return;
    setFilters(changed);
    setSearchInput(changed.q);
  }, [search]);

  const currentQ = useRef(initial.q);
  currentQ.current = filters.q;
  /** Applies new filters at once; the search box follows when the search text itself changed (Clear all, a pill). */
  const update = useCallback((next: FeedFilters) => {
    if (next.q !== currentQ.current) setSearchInput(next.q);
    setFilters(next);
  }, []);

  return { filters, update, searchInput, setSearchInput };
}
