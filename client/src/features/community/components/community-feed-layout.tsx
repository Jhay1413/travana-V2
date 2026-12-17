import { Fragment, useState, type ReactNode } from "react";
import { Search } from "lucide-react";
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

const FOCUS = "focus-visible:outline focus-visible:outline-[3px] focus-visible:outline-offset-2 focus-visible:outline-[#F59E0B]";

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
      <div className="flex flex-wrap items-end justify-between gap-[18px] rounded-[20px] bg-[linear-gradient(120deg,#0F1B2E,#2D4262)] px-[26px] py-[22px] text-white">
        <div>
          <div className="text-[13px] text-[#CBD5E1]">Community · {todayText()}</div>
          <h1 className="m-0 mt-1 text-[28px] font-semibold" data-testid="text-community-title">Community posts</h1>
          <p className="m-0 mt-1 min-h-[21px] text-[#E2E8F0]" data-testid="text-community-counts">{heroSub(summary)}</p>
        </div>
        <div role="tablist" aria-label="When posted" className="flex gap-1 rounded-[14px] bg-white/10 p-1">
          {tabs.map((t) => {
            const on = filters.when === t.key;
            return (
              <button
                key={t.key}
                type="button"
                role="tab"
                aria-selected={on}
                onClick={() => onFiltersChange({ ...filters, when: t.key })}
                className={cn(
                  "inline-flex min-h-10 cursor-pointer items-center gap-2 rounded-[10px] border-0 px-3.5 text-[13px] font-semibold",
                  FOCUS,
                  on ? "bg-[#F59E0B] text-[#1F2D44]" : "bg-transparent text-white",
                )}
                data-testid={`tab-when-${t.key}`}
              >
                {t.label}
                <span className={cn("rounded-full px-[7px] py-px text-[11px]", on ? "bg-[rgba(31,45,68,.15)]" : "bg-white/15")}>{t.count}</span>
              </button>
            );
          })}
        </div>
      </div>

      {props.toolbar}

      <div role="group" aria-label="Holiday type" className="flex gap-2 overflow-x-auto pb-0.5">
        {tiles.map((tile) => {
          const [from, to] = regionColours(tile.key);
          return (
            <button
              key={tile.key}
              type="button"
              aria-pressed={tile.on}
              onClick={() => pickTile(tile.key)}
              className={cn(
                "flex-[1_0_128px] cursor-pointer rounded-[14px] bg-white px-3 py-2.5 text-left",
                FOCUS,
                tile.on ? "border-2 border-[#1F2D44] shadow-[0_0_0_3px_#E2E8F0]" : "border border-[#E3E8EF]",
                tile.count === 0 && !tile.on && "opacity-50",
              )}
              data-testid={`tile-region-${tile.key}`}
            >
              <span className="mb-2 block h-1.5 rounded-full" style={{ background: `linear-gradient(90deg, ${from}, ${to})` }} />
              <span className="block whitespace-nowrap text-[13px] font-semibold text-[#1F2937]">{tile.label}</span>
              <span className="block text-[11px] text-[#4B5563]">{tile.countText}</span>
            </button>
          );
        })}
      </div>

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
            <label className="flex h-11 flex-[1_1_260px] items-center gap-2 rounded-xl border border-[#CBD5E1] bg-white px-3">
              <Search className="h-4 w-4 text-[#4B5563]" aria-hidden="true" />
              <span className="sr-only">Search posts</span>
              <input
                type="search"
                placeholder="Search posts, hotels or resorts"
                value={props.searchInput}
                onChange={(e) => props.onSearchInputChange(e.target.value)}
                className="min-w-0 flex-1 border-0 bg-transparent text-[14px] outline-none"
                data-testid="input-search-community-posts"
              />
            </label>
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
              <button
                key={`${pill.key}:${pill.value}`}
                type="button"
                onClick={() => onFiltersChange(removePill(filters, pill))}
                aria-label={pill.aria}
                className={cn("inline-flex min-h-8 cursor-pointer items-center gap-1.5 rounded-full border border-[#FDE68A] bg-[#FFFBEB] px-2.5 text-[12px] font-semibold text-[#92400E]", FOCUS)}
                data-testid={`pill-${pill.key}-${pill.value}`}
              >
                {pill.label}
                <span aria-hidden="true" className="text-[14px]">×</span>
              </button>
            ))}
          </div>

          {props.isLoading ? (
            <div className="flex justify-center py-20"><Spinner className="h-8 w-8" /></div>
          ) : props.isError ? (
            <p className="py-16 text-center text-sm font-medium text-red-600">Failed to load community deals. Please try refreshing the page.</p>
          ) : items.length === 0 ? (
            <div className="rounded-[18px] border border-dashed border-[#CBD5E1] bg-white p-8 text-center" data-testid="empty-community-posts">
              <div className="text-[16px] font-semibold">No posts match all of these filters</div>
              <p className="m-0 mb-3 mt-1 text-[#4B5563]">{emptyHint(pills.length)}</p>
              <button
                type="button"
                onClick={clearAll}
                className={cn("h-11 cursor-pointer rounded-xl border-0 bg-[#F59E0B] px-[18px] font-bold text-[#1F2D44]", FOCUS)}
                data-testid="button-clear-all-filters"
              >
                Clear all filters
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">{items.map((item) => <Fragment key={item.id}>{props.renderCard(item)}</Fragment>)}</div>
          )}

          {!props.isLoading && !props.isError && props.hasMore && (
            <div className="flex flex-col items-center gap-1.5 pt-1.5">
              <span className="text-[12px] text-[#4B5563]" data-testid="text-shown-count">{shownText(items.length, props.total)}</span>
              <span className="block h-1 w-[220px] overflow-hidden rounded-full bg-[#E3E8EF]">
                <span className="block h-full rounded-full bg-[#F59E0B]" style={{ width: `${shownPercent(items.length, props.total)}%` }} />
              </span>
              <button
                type="button"
                disabled={props.isFetchingMore}
                onClick={props.onShowMore}
                className={cn("mt-1.5 inline-flex h-11 cursor-pointer items-center gap-2 rounded-xl border border-[#CBD5E1] bg-white px-5 font-semibold disabled:cursor-default disabled:opacity-60", FOCUS)}
                data-testid="button-show-more"
              >
                {props.isFetchingMore && <Spinner className="h-4 w-4" />}
                {showMoreLabel(items.length, props.total)}
              </button>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
