import { useEffect, useRef, useState } from "react";
import { TRIP_LIMITS } from "@shared/trip-explorer/trip-explorer.contract";

const DEBOUNCE_MS = 300;

interface SearchBoxProps {
  /** The committed search text (what the filters hold). */
  value: string;
  onCommit: (text: string) => void;
}

/** Search box that commits to the filters 300 ms after the last keystroke, and follows external resets (Clear all, views). */
export function SearchBox({ value, onCommit }: SearchBoxProps) {
  const [text, setText] = useState(value);
  const typed = useRef(value);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  // The filters changed from outside (Clear all, a view): show their text and drop any pending commit.
  useEffect(() => {
    if (typed.current.trim() === value.trim()) return;
    typed.current = value;
    setText(value);
    if (timer.current) clearTimeout(timer.current);
  }, [value]);

  useEffect(() => () => {
    if (timer.current) clearTimeout(timer.current);
  }, []);

  const change = (next: string) => {
    typed.current = next;
    setText(next);
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => onCommit(next), DEBOUNCE_MS);
  };

  return (
    <label className="flex h-11 min-w-60 items-center gap-2 rounded-xl border border-[#CBD5E1] px-3">
      <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#4B5563" strokeWidth="2" strokeLinecap="round">
        <circle cx="11" cy="11" r="7" />
        <path d="m20 20-3.5-3.5" />
      </svg>
      <span className="sr-only">Search</span>
      <input
        type="search"
        placeholder="Client, title, HAY number…"
        value={text}
        maxLength={TRIP_LIMITS.searchMax}
        onChange={(e) => change(e.target.value)}
        className="min-w-0 flex-1 border-0 bg-transparent text-sm outline-none focus-visible:outline-none"
        data-testid="input-trip-search"
      />
    </label>
  );
}
