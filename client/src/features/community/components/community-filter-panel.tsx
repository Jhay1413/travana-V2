import { useState, type ReactNode } from "react";
import { cn } from "@/lib/utils";
import { PRICE_BUCKETS, WHO_FOR_VALUES, toggleValue, type FeedFilters } from "../lib/community-feed";
import { destinationModel, facetOptions, type FacetOption } from "../lib/community-feed-view";
import type { CommunityFacets } from "../types";

const FOCUS = "focus-visible:outline focus-visible:outline-[3px] focus-visible:outline-offset-2 focus-visible:outline-[#F59E0B]";

interface OptionRowProps {
  option: FacetOption;
  onPick: () => void;
  testId: string;
}

function OptionRow({ option, onPick, testId }: OptionRowProps) {
  return (
    <button
      type="button"
      aria-pressed={option.on}
      disabled={option.off}
      onClick={onPick}
      className={cn(
        "flex min-h-[34px] items-center gap-2.5 rounded-lg border-0 px-1.5 text-[13px] text-[#1F2937]",
        FOCUS,
        option.off ? "cursor-default opacity-40" : "cursor-pointer",
        option.on ? "bg-[#F8FAFC]" : "bg-transparent",
      )}
      data-testid={testId}
    >
      <span
        className={cn(
          "grid h-[18px] w-[18px] flex-none place-items-center rounded-[5px] text-[12px] font-bold",
          option.on ? "border-[1.5px] border-[#1F2D44] bg-[#1F2D44] text-white" : "border-[1.5px] border-[#CBD5E1] bg-white",
        )}
      >
        {option.on ? "✓" : ""}
      </span>
      <span className="flex-1 text-left">{option.label}</span>
      <span className="text-[11px] text-[#4B5563]">{option.count}</span>
    </button>
  );
}

interface GroupProps {
  label: string;
  note?: string;
  children: ReactNode;
}

function Group({ label, note = "", children }: GroupProps) {
  return (
    <div role="group" aria-label={label} className="border-t border-[#F1F4F8] pt-3">
      <div className="mb-2 flex items-baseline justify-between">
        <span className="text-[12px] font-semibold text-[#1F2937]">{label}</span>
        <span className="text-[11px] text-[#4B5563]">{note}</span>
      </div>
      {children}
    </div>
  );
}

export interface CommunityFilterPanelProps {
  filters: FeedFilters;
  facets: CommunityFacets | undefined;
  /** Labels of the picked holiday-type tiles, for the Destination note ("In Mediterranean"). */
  pickedRegionLabels: string[];
  hasActive: boolean;
  /** The Destination search box text (owned by the page so Clear all can empty it). */
  destSearch: string;
  onDestSearchChange: (value: string) => void;
  onChange: (next: FeedFilters) => void;
  onClearAll: () => void;
}

/** The sticky Filters panel: Destination (search + top 8), Price per person, Board, Who it's for, Flying from. */
export function CommunityFilterPanel({ filters, facets, pickedRegionLabels, hasActive, destSearch, onDestSearchChange: setDestSearch, onChange, onClearAll }: CommunityFilterPanelProps) {
  const [destAll, setDestAll] = useState(false);
  const dest = destinationModel(facets?.dests, filters.dests, destSearch, destAll, pickedRegionLabels);
  const priceCounts = new Map((facets?.price ?? []).map((p) => [p.key, p.count]));

  return (
    <aside aria-label="Filters" className="flex flex-col gap-4 rounded-[18px] border border-[#E3E8EF] bg-white p-4 lg:sticky lg:top-3 lg:w-[250px] lg:flex-none" data-testid="community-filters">
      <div className="flex items-center justify-between">
        <h2 className="m-0 text-[16px] font-semibold">Filters</h2>
        <button
          type="button"
          onClick={onClearAll}
          disabled={!hasActive}
          className={cn("min-h-8 border-0 bg-transparent py-1 text-[12px] font-semibold", FOCUS, hasActive ? "cursor-pointer text-[#B45309]" : "cursor-default text-[#9CA3AF]")}
          data-testid="button-clear-filters"
        >
          Clear all
        </button>
      </div>

      <Group label="Destination" note={dest.note}>
        <input
          type="search"
          aria-label="Find a destination"
          placeholder="Find a destination"
          value={destSearch}
          onChange={(e) => setDestSearch(e.target.value)}
          className={cn("mb-2 box-border h-[38px] w-full rounded-[10px] border border-[#CBD5E1] px-2.5 text-[13px]", FOCUS)}
          data-testid="input-destination-search"
        />
        <div className="flex flex-col gap-0.5">
          {dest.options.map((o) => (
            <OptionRow key={o.value} option={o} onPick={() => onChange({ ...filters, dests: toggleValue(filters.dests, o.value) })} testId={`filter-dest-${o.value}`} />
          ))}
        </div>
        {dest.hasMore && (
          <button
            type="button"
            onClick={() => setDestAll((v) => !v)}
            className={cn("mt-1 min-h-8 cursor-pointer border-0 bg-transparent py-1 text-[12px] font-semibold text-[#B45309]", FOCUS)}
            data-testid="button-destination-more"
          >
            {dest.moreLabel}
          </button>
        )}
      </Group>

      <Group label="Price per person">
        <div className="flex flex-col gap-0.5">
          {PRICE_BUCKETS.map((b) => {
            const on = filters.price.includes(b.key);
            const count = priceCounts.get(b.key) ?? 0;
            const option: FacetOption = { value: b.key, label: b.label, count, on, off: count === 0 && !on };
            return <OptionRow key={b.key} option={option} onPick={() => onChange({ ...filters, price: toggleValue(filters.price, b.key) })} testId={`filter-price-${b.key}`} />;
          })}
        </div>
      </Group>

      <Group label="Board">
        <div className="flex flex-col gap-0.5">
          {facetOptions(facets?.board, filters.board).map((o) => (
            <OptionRow key={o.value} option={o} onPick={() => onChange({ ...filters, board: toggleValue(filters.board, o.value) })} testId={`filter-board-${o.value}`} />
          ))}
        </div>
      </Group>

      <Group label="Who it’s for">
        <div className="flex flex-col gap-0.5">
          {facetOptions(facets?.who, filters.who, WHO_FOR_VALUES).map((o) => (
            <OptionRow key={o.value} option={o} onPick={() => onChange({ ...filters, who: toggleValue(filters.who, o.value) })} testId={`filter-who-${o.value}`} />
          ))}
        </div>
      </Group>

      <Group label="Flying from">
        <div className="flex flex-col gap-0.5">
          {facetOptions(facets?.from, filters.from).map((o) => (
            <OptionRow key={o.value} option={o} onPick={() => onChange({ ...filters, from: toggleValue(filters.from, o.value) })} testId={`filter-from-${o.value}`} />
          ))}
        </div>
      </Group>
    </aside>
  );
}
