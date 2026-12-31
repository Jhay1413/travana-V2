import { Fragment, useState, type ReactNode } from "react";
import { BOARD_GRID, FOCUS } from "@/components/shared/post-board/classes";
import { GradientTiles } from "@/components/shared/post-board/gradient-tiles";
import { HeroTabs, PostBoardHero } from "@/components/shared/post-board/hero";
import { BoardSearchBox, EmptyResults, RemovablePill, ShowMoreFooter } from "@/components/shared/post-board/results";
import { Spinner } from "@/components/ui/spinner";
import { cn } from "@/lib/utils";
import { SORT_OPTIONS, clearFeedFilters, feedPills, removePill, toggleValue, type FeedFilters } from "../lib/community-feed";
import {
  emptyHint,
  heroSub,
  regionLabelMap,
  regionColours,
  regionTileModels,
  resultText,
  shownPercent,
  shownText,
  showMoreLabel,
  todayText,
  whenTabModels,
} from "../lib/community-feed-view";
import type { CommunityFacets, CommunitySummary } from "../types";
import { CommunityFilterPanel } from "./community-filter-panel";

export interface CommunityFeedLayoutProps<T extends { id: string }> {
  filters: FeedFilters;
  onFiltersChange: (next: FeedFilters) => void;
  searchInput: string;
  onSearchInputChange: (value: string) => void;
  facets: CommunityFacets | undefined;
  summary: CommunitySummary | undefined;
  /** Posts matching the filters (all pages). */
  total: number;
  items: T[];
  isLoading: boolean;
  isError: boolean;
  hasMore: boolean;
  isFetchingMore: boolean;
  onShowMore: () => void;
  renderCard: (item: T) => ReactNode;
  /** Deal finder only: the Add deal button and All / Mine toggle, shown between the hero and the tiles. */
  toolbar?: ReactNode;
}

/**
 * The Community posts page body, as designed: hero with When tabs, holiday-type tiles, the Filters panel, then
 * search and sort, the result count with removable pills, the card grid and "Show 24 more". Used by the agency
 * board and the deal finder board; they differ only in the cards' buttons and the toolbar.
 */
export function CommunityFeedLayout<T extends { id: string }>(props: CommunityFeedLayoutProps<T>) {
  const { filters, onFiltersChange, facets, summary, items } = props;
  const labels = regionLabelMap(facets?.regions);
  const pills = feedPills(filters, labels);
  const tabs = whenTabModels(facets);
  const tiles = regionTileModels(facets?.regions, filters.regions);
  const [destSearch, setDestSearch] = useState("");
  const clearAll = () => {
    setDestSearch("");
    onFiltersChange(clearFeedFilters(filters));
  };
  const pickedRegionLabels = filters.regions.map((key) => labels[key] ?? key);

  const pickTile = (key: string) => {
    if (key === "all") onFiltersChange({ ...filters, regions: [], dests: [] });
    // A different set of types means a different set of places, so the picked places are dropped.
    else onFiltersChange({ ...filters, regions: toggleValue(filters.regions, key), dests: [] });
  };

  return (
    <div className="flex flex-col gap-[18px] text-[14px] text-[#1F2937]" data-testid="community-feed">
      <PostBoardHero eyebrow={`Community · ${todayText()}`} title="Community posts" sub={heroSub(summary)} titleTestId="text-community-title" subTestId="text-community-counts">
        <HeroTabs
          label="When posted"
          tabs={tabs.map((t) => ({ ...t, testId: `tab-when-${t.key}` }))}
          value={filters.when}
          onPick={(when) => onFiltersChange({ ...filters, when })}
        />
      </PostBoardHero>

      {props.toolbar}

      <GradientTiles
        label="Holiday type"
        tiles={tiles.map((tile) => ({
          ...tile,
          faded: tile.count === 0 && !tile.on,
          colours: regionColours(tile.key),
          testId: `tile-region-${tile.key}`,
        }))}
        onPick={pickTile}
      />

      <div className="flex flex-col items-start gap-5 lg:flex-row">
        <CommunityFilterPanel
          filters={filters}
          facets={facets}
          pickedRegionLabels={pickedRegionLabels}
          hasActive={pills.length > 0}
          destSearch={destSearch}
          onDestSearchChange={setDestSearch}
          onChange={onFiltersChange}
          onClearAll={clearAll}
        />

        <section aria-labelledby="community-results" className="flex min-w-0 flex-1 flex-col gap-3.5 self-stretch">
          <div className="flex flex-wrap items-center gap-2.5">
            <BoardSearchBox label="Search posts" placeholder="Search posts, hotels or resorts" value={props.searchInput} onChange={props.onSearchInputChange} testId="input-search-community-posts" />
            <label className="flex items-center gap-2 text-[13px] text-[#4B5563]">
              Sort by
              <select
                value={filters.sort}
                onChange={(e) => onFiltersChange({ ...filters, sort: SORT_OPTIONS.find((s) => s.key === e.target.value)?.key ?? "new" })}
                className={cn("h-11 rounded-xl border border-[#CBD5E1] bg-white px-2.5 text-[14px] text-[#1F2937]", FOCUS)}
                data-testid="select-community-sort"
              >
                {SORT_OPTIONS.map((s) => (
                  <option key={s.key} value={s.key}>{s.label}</option>
                ))}
              </select>
            </label>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <h2 id="community-results" className="m-0 mr-2 text-[16px] font-semibold" data-testid="text-result-count">{resultText(props.total)}</h2>
            {pills.map((pill) => (
              <RemovablePill
                key={`${pill.key}:${pill.value}`}
                label={pill.label}
                ariaLabel={pill.aria}
                onRemove={() => onFiltersChange(removePill(filters, pill))}
                testId={`pill-${pill.key}-${pill.value}`}
              />
            ))}
          </div>

          {props.isLoading ? (
            <div className="flex justify-center py-20"><Spinner className="h-8 w-8" /></div>
          ) : props.isError ? (
            <p className="py-16 text-center text-sm font-medium text-red-600">Failed to load community deals. Please try refreshing the page.</p>
          ) : items.length === 0 ? (
            <EmptyResults title="No posts match all of these filters" hint={emptyHint(pills.length)} onClear={clearAll} testId="empty-community-posts" />
          ) : (
            <div className={BOARD_GRID}>{items.map((item) => <Fragment key={item.id}>{props.renderCard(item)}</Fragment>)}</div>
          )}

          {!props.isLoading && !props.isError && props.hasMore && (
            <ShowMoreFooter
              progress={{ text: shownText(items.length, props.total), percent: shownPercent(items.length, props.total) }}
              label={showMoreLabel(items.length, props.total)}
              busy={props.isFetchingMore}
              onClick={props.onShowMore}
            />
          )}
        </section>
      </div>
    </div>
  );
}
