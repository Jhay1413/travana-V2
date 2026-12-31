import { useState } from "react";
import { destinationModel, toggleValue, type FacetValue } from "./facets";
import { FilterGroup, OptionRow, PanelInput, PanelMoreButton } from "./filter-panel";

export interface DestinationGroupProps {
  values: FacetValue[] | undefined;
  selected: string[];
  /** The find box text (owned by the board so Clear all can empty it). */
  search: string;
  onSearchChange: (value: string) => void;
  /** Labels of the picked holiday-type tiles, for the note ("In Mediterranean"). */
  pickedRegionLabels: string[];
  onChange: (dests: string[]) => void;
}

/** The Destination group of a post board's Filters panel: find box, top 8, "Show all N", counts. */
export function DestinationGroup({ values, selected, search, onSearchChange, pickedRegionLabels, onChange }: DestinationGroupProps) {
  const [showAll, setShowAll] = useState(false);
  const dest = destinationModel(values, selected, search, showAll, pickedRegionLabels);

  return (
    <FilterGroup label="Destination" note={dest.note}>
      <PanelInput type="search" label="Find a destination" placeholder="Find a destination" value={search} onChange={onSearchChange} testId="input-destination-search" />
      <div className="flex flex-col gap-0.5">
        {dest.options.map((o) => (
          <OptionRow key={o.value} option={o} onPick={() => onChange(toggleValue(selected, o.value))} testId={`filter-dest-${o.value}`} />
        ))}
      </div>
      {dest.hasMore && <PanelMoreButton label={dest.moreLabel} onClick={() => setShowAll((v) => !v)} testId="button-destination-more" />}
    </FilterGroup>
  );
}
