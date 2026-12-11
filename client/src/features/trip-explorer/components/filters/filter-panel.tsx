import { useEffect, useState, type ReactNode } from "react";
import type { TripFilters, TripOptionsResponse } from "@shared/trip-explorer/trip-explorer.contract";
import { CREATED_OPTIONS, GUEST_OPTIONS, SOURCE_OPTIONS, parsePriceInput, priceRangeError, toggleIn, travelOptions } from "../../lib/trip-filter-options";
import { isStatusOptionOn, statusOptions, toggleStatusOption } from "../../lib/trip-status";
import { cn } from "@/lib/utils";
import { chipClass } from "../styles";

interface FilterPanelProps {
  filters: TripFilters;
  options: TripOptionsResponse | undefined;
  showAgents: boolean;
  /** The current UK year (for the "In <year+1>" travel option). */
  year: number;
  onPatch: (patch: Partial<TripFilters>) => void;
}

function Group({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div>
      <div className="mb-1.5 text-xs font-semibold text-[#374151]">{label}</div>
      <div className="flex flex-wrap gap-1.5">{children}</div>
    </div>
  );
}

function Chip({ on, onClick, testId, children }: { on: boolean; onClick: () => void; testId: string; children: ReactNode }) {
  return (
    <button type="button" aria-pressed={on} onClick={onClick} className={chipClass(on)} data-testid={testId}>
      {children}
    </button>
  );
}

const slug = (text: string) => text.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");

function PriceInput({
  label,
  value,
  testId,
  invalid,
  onCommit,
}: {
  label: string;
  value: number | null;
  testId: string;
  invalid: boolean;
  /** Returns false when the value was refused: the box then goes back to the last accepted value. */
  onCommit: (v: number | null) => boolean;
}) {
  const [text, setText] = useState(value === null ? "" : String(value));
  useEffect(() => setText(value === null ? "" : String(value)), [value]);
  const commit = () => {
    const parsed = parsePriceInput(text);
    if (parsed !== value && onCommit(parsed)) return;
    setText(value === null ? "" : String(value));
  };
  return (
    <label className="flex items-center gap-1.5 text-xs">
      {label}
      <input
        type="text"
        inputMode="numeric"
        value={text}
        onChange={(e) => setText(e.target.value.replace(/\D/g, ""))}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === "Enter") commit();
        }}
        aria-invalid={invalid || undefined}
        className={cn("box-border h-10 w-[90px] rounded-[10px] border px-2.5 text-sm", invalid ? "border-[#B91C1C]" : "border-[#CBD5E1]")}
        data-testid={testId}
      />
    </label>
  );
}

/** The two-column filter panel under the toolbar. */
export function FilterPanel({ filters, options, showAgents, year, onPatch }: FilterPanelProps) {
  const [priceError, setPriceError] = useState<string | null>(null);
  // From above To is refused before anything is sent: the box goes back to its last value and the message says why.
  const commitPrice = (patch: Pick<TripFilters, "priceMin"> | Pick<TripFilters, "priceMax">): boolean => {
    const error = priceRangeError("priceMin" in patch ? patch.priceMin : filters.priceMin, "priceMax" in patch ? patch.priceMax : filters.priceMax);
    setPriceError(error);
    if (error) return false;
    onPatch(patch);
    return true;
  };
  useEffect(() => setPriceError(null), [filters.priceMin, filters.priceMax]);
  return (
    <div className="grid grid-cols-1 gap-x-6 gap-y-3.5 rounded-[14px] border border-[#EEF1F5] bg-[#F8FAFC] p-3.5 md:grid-cols-2">
      <Group label="Status">
        {statusOptions(filters.kind).map((option) => (
          <Chip
            key={option.id}
            on={isStatusOptionOn(filters.statuses, option)}
            onClick={() => onPatch({ statuses: toggleStatusOption(filters.statuses, option) })}
            testId={`chip-trip-filter-status-${option.id}`}
          >
            {option.label}
          </Chip>
        ))}
      </Group>
      {showAgents && (
        <Group label="Agent">
          {(options?.agents ?? []).map((agent) => (
            <Chip
              key={agent.id}
              on={filters.agentIds.includes(agent.id)}
              onClick={() => onPatch({ agentIds: toggleIn(filters.agentIds, agent.id) })}
              testId={`chip-trip-filter-agent-${agent.id}`}
            >
              {agent.name}
            </Chip>
          ))}
        </Group>
      )}
      <Group label="Travel date">
        {travelOptions(year).map((o) => (
          <Chip key={o.value} on={filters.travel === o.value} onClick={() => onPatch({ travel: o.value })} testId={`chip-trip-filter-travel-${o.value}`}>
            {o.label}
          </Chip>
        ))}
      </Group>
      <Group label="Created">
        {CREATED_OPTIONS.map((o) => (
          <Chip key={o.value} on={filters.created === o.value} onClick={() => onPatch({ created: o.value })} testId={`chip-trip-filter-created-${o.value}`}>
            {o.label}
          </Chip>
        ))}
      </Group>
      <Group label="Guests">
        {GUEST_OPTIONS.map((o) => (
          <Chip key={o.value} on={filters.guests === o.value} onClick={() => onPatch({ guests: o.value })} testId={`chip-trip-filter-guests-${o.value}`}>
            {o.label}
          </Chip>
        ))}
      </Group>
      <Group label="Destination">
        {(options?.destinations ?? []).map((name) => (
          <Chip
            key={name}
            on={filters.destinations.includes(name)}
            onClick={() => onPatch({ destinations: toggleIn(filters.destinations, name) })}
            testId={`chip-trip-filter-destination-${slug(name)}`}
          >
            {name}
          </Chip>
        ))}
      </Group>
      <Group label="Came in by">
        {SOURCE_OPTIONS.map((o) => (
          <Chip key={o.value} on={filters.sources.includes(o.value)} onClick={() => onPatch({ sources: toggleIn(filters.sources, o.value) })} testId={`chip-trip-filter-source-${o.value}`}>
            {o.label}
          </Chip>
        ))}
      </Group>
      <div>
        <div className="mb-1.5 text-xs font-semibold text-[#374151]">Price</div>
        <div className="flex items-center gap-2">
          <PriceInput label="From £" value={filters.priceMin} testId="input-trip-price-min" invalid={priceError !== null} onCommit={(v) => commitPrice({ priceMin: v })} />
          <PriceInput label="to £" value={filters.priceMax} testId="input-trip-price-max" invalid={priceError !== null} onCommit={(v) => commitPrice({ priceMax: v })} />
        </div>
        {priceError && (
          <p role="alert" className="m-0 mt-1.5 text-xs font-semibold text-[#B91C1C]" data-testid="text-trip-price-error">
            {priceError}
          </p>
        )}
      </div>
    </div>
  );
}
