import { agentChips, filterChips } from "../lib/status";
import type { BalanceFilter, BalanceSummary } from "../types";
import { chipClass } from "./classes";

interface FilterChipsProps {
  summary: BalanceSummary;
  filter: BalanceFilter;
  agentId: string | null;
  onFilter: (filter: BalanceFilter) => void;
  onAgent: (agentId: string | null) => void;
}

/** Six status filters with counts, then "Every agent" and one chip per agent. */
export function FilterChips({ summary, filter, agentId, onFilter, onAgent }: FilterChipsProps) {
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
      {agentChips(summary.agents, agentId).map((a, i) => (
        <button
          key={a.id ?? "all"}
          type="button"
          aria-pressed={a.pressed}
          onClick={() => onAgent(a.id)}
          className={`${chipClass(a.pressed)}${i === 0 ? " ml-3" : ""}`}
          data-testid={`chip-balances-agent-${a.id ?? "all"}`}
        >
          {a.label}
        </button>
      ))}
    </div>
  );
}
