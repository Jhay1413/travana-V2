import { DestinationGroup } from "@/components/shared/post-board/destination-group";
import { FilterGroup as Group, FilterPanel, OptionRow } from "@/components/shared/post-board/filter-panel";
import { PRICE_BUCKETS, WHO_FOR_VALUES, toggleValue, type FeedFilters } from "../lib/community-feed";
import { facetOptions, type FacetOption } from "../lib/community-feed-view";
import type { CommunityFacets } from "../types";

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
  const priceCounts = new Map((facets?.price ?? []).map((p) => [p.key, p.count]));

  return (
    <FilterPanel hasActive={hasActive} onClearAll={onClearAll} testId="community-filters">
      <DestinationGroup
        values={facets?.dests}
        selected={filters.dests}
        search={destSearch}
        onSearchChange={setDestSearch}
        pickedRegionLabels={pickedRegionLabels}
        onChange={(dests) => onChange({ ...filters, dests })}
      />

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
    </FilterPanel>
  );
}
