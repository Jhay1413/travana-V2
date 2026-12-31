import { useState } from "react";
import { DestinationGroup } from "@/components/shared/post-board/destination-group";
import type { FacetValue } from "@/components/shared/post-board/facets";
import { FilterGroup, FilterPanel, OptionRow, PanelInput, PanelMoreButton } from "@/components/shared/post-board/filter-panel";
import { useTags } from "@/features/tag";
import { pickStatus, SHOW_OPTIONS, statusOptions, tagModel, WHEN_OPTIONS } from "./board-view";
import type { GridFilters } from "./grid-filters";

export interface SocialFilterPanelProps {
  filters: GridFilters;
  onChange: (patch: Partial<GridFilters>) => void;
  tagNames: string[];
  onTagNamesChange: (names: string[]) => void;
  statuses: ReturnType<typeof statusOptions>;
  destValues: FacetValue[] | undefined;
  /** The Destination find box text (owned by the board so Clear all can empty it). */
  destSearch: string;
  onDestSearchChange: (value: string) => void;
  /** Labels of the picked type tiles, for the Destination note. */
  pickedTypeLabels: string[];
  /** The tag find box text (owned by the board so Clear all can empty it). */
  tagSearch: string;
  onTagSearchChange: (value: string) => void;
  hasActive: boolean;
  onClearAll: () => void;
}

/** The Filters panel of the Social posts board. Only Status and Destination are counted by the server. */
export function SocialFilterPanel(props: SocialFilterPanelProps) {
  const { filters, onChange, tagNames, onTagNamesChange, tagSearch, onTagSearchChange, hasActive, onClearAll } = props;
  const [showAllTags, setShowAllTags] = useState(false);
  const { data: availableTags } = useTags();
  const tags = tagModel((availableTags ?? []).map((t) => t.name), tagNames, tagSearch, showAllTags);

  return (
    <FilterPanel hasActive={hasActive} onClearAll={onClearAll} testId="social-filters">
      <FilterGroup label="Status">
        <div className="flex flex-col gap-0.5">
          {props.statuses.map((s) => (
            <OptionRow key={s.key} option={s.option} onPick={() => onChange({ status: pickStatus(filters.status, s.key) })} testId={s.testId} />
          ))}
        </div>
      </FilterGroup>

      <DestinationGroup
        values={props.destValues}
        selected={filters.dests}
        search={props.destSearch}
        onSearchChange={props.onDestSearchChange}
        pickedRegionLabels={props.pickedTypeLabels}
        onChange={(dests) => onChange({ dests })}
      />

      <FilterGroup label="When scheduled">
        <div className="flex flex-col gap-0.5">
          {WHEN_OPTIONS.map((o) => (
            <OptionRow key={o.value} option={{ label: o.label, on: filters.when === o.value }} onPick={() => onChange({ when: o.value })} testId={`option-when-${o.value}`} />
          ))}
        </div>
        {filters.when === "custom" && (
          <div className="mt-2">
            <span className="mb-1 block text-[12px] text-[#4B5563]">From</span>
            <PanelInput type="date" label="From date" value={filters.from} max={filters.to || undefined} onChange={(from) => onChange({ from })} testId="input-when-from" />
            <span className="mb-1 block text-[12px] text-[#4B5563]">To</span>
            <PanelInput type="date" label="To date" value={filters.to} min={filters.from || undefined} onChange={(to) => onChange({ to })} testId="input-when-to" />
          </div>
        )}
      </FilterGroup>

      <FilterGroup label="Show">
        <div className="flex flex-col gap-0.5">
          {SHOW_OPTIONS.map((o) => {
            const on = filters.tag === o.value;
            return <OptionRow key={o.value} option={{ label: o.label, on }} onPick={() => onChange({ tag: on ? "any" : o.value })} testId={`option-show-${o.value}`} />;
          })}
        </div>
      </FilterGroup>

      <FilterGroup label="Quote tags">
        {tags.total === 0 ? (
          <p className="m-0 text-[12px] text-[#4B5563]" data-testid="text-no-tags">No tags yet</p>
        ) : (
          <>
            {(tags.hasMore || tagSearch) && (
              <PanelInput type="search" label="Find a tag" placeholder="Find a tag" value={tagSearch} onChange={onTagSearchChange} testId="input-tag-search" />
            )}
            <div className="flex flex-col gap-0.5">
              {tags.options.map((o) => (
                <OptionRow
                  key={o.value}
                  option={o}
                  onPick={() => onTagNamesChange(o.on ? tagNames.filter((n) => n !== o.value) : [...tagNames, o.value])}
                  testId={`filter-tag-${o.value}`}
                />
              ))}
            </div>
            {tags.hasMore && <PanelMoreButton label={tags.moreLabel} onClick={() => setShowAllTags((v) => !v)} testId="button-tags-more" />}
          </>
        )}
      </FilterGroup>
    </FilterPanel>
  );
}
