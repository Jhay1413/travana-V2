import { filterChips } from "../lib/status";
import type { BalanceFilter, BalanceSummary } from "../types";
import { chipClass } from "./classes";

interface FilterChipsProps {
  summary: BalanceSummary;
  filter: BalanceFilter;
  onFilter: (filter: BalanceFilter) => void;
}

/** Six status filters with their counts. */
export function FilterChips({ summary, filter, onFilter }: FilterChipsProps) {
  return (
    <div className="mt-3 flex flex-wrap gap-1.5" data-testid="balances-chips">
      {filterChips(summary, filter).map((c) => (
        <button
          key={c.value}
          type="button"
          aria-pressed={c.pressed}
          onClick={() => onFilter(c.value)}
          className={chipClass(c.pressed)}
          data-testid={`chip-balances-${c.value}`}
        >
          {c.label}
        </button>
      ))}
    </div>
  );
}
