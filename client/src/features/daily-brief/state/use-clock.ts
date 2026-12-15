import { useEffect, useState } from "react";

/** The current time, refreshed every `intervalMs` (the hero's live clock ticks every 30 seconds). */
export function useClock(intervalMs = 30_000): Date {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const id = window.setInterval(() => setNow(new Date()), intervalMs);
    return () => window.clearInterval(id);
  }, [intervalMs]);
  return now;
}
