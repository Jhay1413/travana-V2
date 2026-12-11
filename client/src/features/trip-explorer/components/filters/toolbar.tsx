import { cn } from "@/lib/utils";
import { LAYOUT_LABELS, TRIP_LAYOUTS, type TripLayout } from "../../state/trip-reducer";
import { FOCUS, segmentClass } from "../styles";
import { SearchBox } from "./search-box";

interface ToolbarProps {
  query: string;
  filterCount: number;
  filtersOpen: boolean;
  hasActive: boolean;
  layout: TripLayout;
  /** Changes whenever the filters are replaced as a whole (a view, Clear all): the search box then restarts from `query`. */
  resetKey: number;
  onQuery: (text: string) => void;
  onToggleFilters: () => void;
  onClear: () => void;
  onLayout: (layout: TripLayout) => void;
}

/** Search, the Filters button, Clear all and the layout switch. */
export function Toolbar(props: ToolbarProps) {
  const { filtersOpen, filterCount } = props;
  // A view, a preset or Clear all replaces the filters as a whole, so the search box starts afresh from their text: text typed in
  // the last 300 ms is still waiting to be committed, and without this it would stay on screen and be applied right after.
  return (
    <div className="flex flex-wrap items-center justify-between gap-2">
      <div className="flex flex-wrap items-center gap-2">
        <SearchBox key={props.resetKey} value={props.query} onCommit={props.onQuery} />
        <button
          type="button"
          aria-expanded={filtersOpen}
          onClick={props.onToggleFilters}
          className={cn(
            "inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-xl border px-3.5 font-semibold",
            filtersOpen || filterCount > 0 ? "border-[#111827]" : "border-[#CBD5E1]",
            filtersOpen ? "bg-[#111827] text-white" : "bg-white text-[#111827]",
            FOCUS,
          )}
          data-testid="button-trip-filters"
        >
          <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
            <path d="M4 6h16M7 12h10M10 18h4" />
          </svg>
          Filters
          {filterCount > 0 && (
            <span className="grid h-5 min-w-5 place-items-center rounded-full bg-[#F59E0B] text-[11px] text-[#111827]" data-testid="text-trip-filter-count">
              {filterCount}
            </span>
          )}
        </button>
        {props.hasActive && (
          <button
            type="button"
            onClick={props.onClear}
            className={cn("min-h-10 cursor-pointer border-0 bg-transparent px-2.5 font-semibold text-[#B45309]", FOCUS)}
            data-testid="button-trip-clear"
          >
            Clear all
          </button>
        )}
      </div>
      <div role="group" aria-label="Layout" className="flex gap-1 rounded-xl bg-[#F1F4F8] p-1">
        {TRIP_LAYOUTS.map((layout) => (
          <button
            key={layout}
            type="button"
            aria-pressed={props.layout === layout}
            onClick={() => props.onLayout(layout)}
            className={segmentClass(props.layout === layout)}
            data-testid={`button-trip-layout-${layout}`}
          >
            {LAYOUT_LABELS[layout]}
          </button>
        ))}
      </div>
    </div>
  );
}
