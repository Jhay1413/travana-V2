import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useLocation } from "wouter";
import { COMMUNITY_REGION_LABELS } from "@shared/community/community-region";
import { BOARD_GRID } from "@/components/shared/post-board/classes";
import { toggleValue } from "@/components/shared/post-board/facets";
import { GradientTiles } from "@/components/shared/post-board/gradient-tiles";
import { BoardSearchBox, EmptyResults, RemovablePill, ShowMoreFooter } from "@/components/shared/post-board/results";
import { shownPercent, shownText } from "@/components/shared/post-board/format";
import { Spinner } from "@/components/ui/spinner";
import { useFreeQuoteBoardFacets, useFreeQuoteStatusCounts, useFreeQuotesInfinite } from "@/features/quote/api/use-quote-queries";
import type { EnrichedQuote } from "@/features/quote/types";
import { usePostActions } from "@/features/social/api/use-post-actions";
import { useGeneralPostsInfinite, useGeneralPostStatusCounts } from "@/features/social/api/use-social-post-queries";
import { buildBoardItems, mergeStatusCounts } from "@/features/social/lib/general-post";
import { parseScheduleDeepLink, parseScheduleQuoteDeepLink, withoutScheduleParam } from "@/features/social/lib/schedule-deep-link";
import { derivePostStatus } from "@/features/social/lib/post-status";
import { SocialPostEditorDialog } from "../editor";
import { CreatePostMenu } from "../create/create-post-menu";
import { SchedulePostDialog } from "../schedule/schedule-post-dialog";
import { useScheduleDialogState } from "../schedule/use-schedule-dialog-state";
import { buildBoardFacetParams, buildCountsLine, buildGeneralBoardQuery, buildGridQueryArgs, DEFAULT_GRID_FILTERS, hasActiveFilters, parseGridFilters, serialiseGridFilters, type GridFilters } from "./grid-filters";
import { allTypesGeneralCount, boardPills, boardStatusCounts, knownTotal, moreLabel, removeBoardPill, resultHeading, statusOptions, typeTiles, type BoardPill } from "./board-view";
import { SocialFilterPanel } from "./social-filter-panel";
import { GeneralPostCard } from "./general-post-card";
import { SocialPostCard } from "./social-post-card";
import { usePostEditorState } from "./use-post-editor-state";

const PAGE_SIZE = 12;

export interface SocialPostsGridProps {
  /**
   * Create flow is controlled by the page: the header's Create button sets `createOpen`
   * to true, and the grid renders the CreatePostMenu (and the editor it leads to).
   */
  createOpen: boolean;
  onCreateOpenChange: (open: boolean) => void;
  /** Receives "24 posts · 12 scheduled · 4 drafts · 3 posted" for the page header. */
  onCountsChange?: (line: string) => void;
}

export function SocialPostsGrid({ createOpen, onCreateOpenChange, onCountsChange }: SocialPostsGridProps) {
  const [, setLocation] = useLocation();
  // Read once on mount: the URL is the persisted copy, the state below the live one.
  const [initial] = useState<GridFilters>(() => parseGridFilters(window.location.search));
  const [filters, setFilters] = useState<GridFilters>(initial);
  const [searchInput, setSearchInput] = useState(initial.q);
  const [tagNames, setTagNames] = useState<string[]>([]);
  const [tagSearch, setTagSearch] = useState("");
  const [destSearch, setDestSearch] = useState("");
  const schedule = useScheduleDialogState();
  const editor = usePostEditorState();
  const actions = usePostActions();

  // Debounce the search box into the filters (400ms).
  useEffect(() => {
    const timer = setTimeout(() => setFilters((f) => (f.q === searchInput.trim() ? f : { ...f, q: searchInput.trim() })), 400);
    return () => clearTimeout(timer);
  }, [searchInput]);

  // Mirror the filters into the URL (replace, so Back doesn't step through every tweak).
  useEffect(() => {
    const next = serialiseGridFilters(filters);
    if (next === window.location.search.replace(/^[?]/, "")) return;
    setLocation(`${window.location.pathname}${next ? `?${next}` : ""}`, { replace: true });
  }, [filters, setLocation]);

  const update = useCallback((patch: Partial<GridFilters>) => {
    setFilters((f) => ({ ...f, ...patch }));
  }, []);

  // Day bounds are taken when the filters change, so the query key stays stable between renders.
  const queryArgs = useMemo(() => buildGridQueryArgs(filters, tagNames), [filters, tagNames]);
  const { data, isLoading: quotesLoading, isError, fetchNextPage, hasNextPage, isFetchingNextPage } = useFreeQuotesInfinite(...queryArgs);
  const facetParams = useMemo(() => buildBoardFacetParams(filters, tagNames), [filters, tagNames]);
  const { data: facets, isPlaceholderData: facetsStale } = useFreeQuoteBoardFacets(facetParams);

  // General posts (no quote) share the board: they are listed first, then the quote cards.
  const generalQuery = useMemo(() => buildGeneralBoardQuery(filters, tagNames), [filters, tagNames]);
  const general = useGeneralPostsInfinite(generalQuery.filter, generalQuery.enabled);
  const { search, from, to } = generalQuery.filter;
  const { data: generalCounts, isPlaceholderData: generalCountsStale } = useGeneralPostStatusCounts({ search, from, to });

  // The hero line describes the whole board, whatever is filtered.
  const { data: allQuoteCounts } = useFreeQuoteStatusCounts();
  const { data: allGeneralCounts } = useGeneralPostStatusCounts({});
  const countsLine = buildCountsLine(mergeStatusCounts(allQuoteCounts, allGeneralCounts));
  useEffect(() => onCountsChange?.(countsLine), [countsLine, onCountsChange]);

  const isLoading = quotesLoading || (generalQuery.enabled && general.isLoading);
  const quotes = useMemo<EnrichedQuote[]>(() => data?.pages.flatMap((page) => page.quotes) ?? [], [data]);

  const generalPosts = useMemo(
    () => (generalQuery.enabled ? (general.data?.pages.flatMap((page) => page.items) ?? []) : []),
    [generalQuery.enabled, general.data],
  );
  const items = useMemo(() => buildBoardItems(generalPosts, quotes), [generalPosts, quotes]);

  // Paging: the general posts load first, one page per press, then the quote pages carry on as before.
  const generalHasNext = generalQuery.enabled && !!general.hasNextPage;
  const hasMore = generalHasNext || !!hasNextPage;
  const isFetchingMore = isFetchingNextPage || general.isFetchingNextPage;
  const loadMore = useCallback(() => {
    if (generalHasNext) void general.fetchNextPage();
    else void fetchNextPage();
  }, [generalHasNext, general, fetchNextPage]);

  // Deep link /social-posts?schedule=<postId> (from Community Posts): open that general post's editor, where it is scheduled.
  // The post is fetched by id once on mount (stale and unmounted responses are dropped inside openGeneralById);
  // the parameter is removed from the URL straight away so a refresh does not reopen it.
  // /social-posts?scheduleQuote=<quoteId> does the same for a social quote (made by "Add to social posts").
  const deepLinkId = useRef<string | null>(parseScheduleDeepLink(window.location.search));
  const deepLinkQuoteId = useRef<string | null>(parseScheduleQuoteDeepLink(window.location.search));
  const openByIdRef = useRef(editor.openGeneralById);
  openByIdRef.current = editor.openGeneralById;
  const openQuoteByIdRef = useRef(editor.openQuoteById);
  openQuoteByIdRef.current = editor.openQuoteById;
  useEffect(() => {
    const quoteId = deepLinkQuoteId.current;
    const id = deepLinkId.current;
    if (!id && !quoteId) return;
    const rest = withoutScheduleParam(window.location.search);
    setLocation(`${window.location.pathname}${rest}`, { replace: true });
    if (quoteId) void openQuoteByIdRef.current(quoteId);
    else if (id) void openByIdRef.current(id);
  }, [setLocation]);

  // A draft is scheduled from the full editor; only "Change time…" on a scheduled post uses the quick dialog.
  const openSchedule = (quote: EnrichedQuote) => {
    if (derivePostStatus(quote) === "scheduled") void schedule.openSchedule(quote, "change-time");
    else void editor.openEditor(quote);
  };

  const clearFilters = () => {
    setFilters(DEFAULT_GRID_FILTERS);
    setSearchInput("");
    setTagSearch("");
    setDestSearch("");
    setTagNames([]);
  };

  const removePill = (pill: BoardPill) => {
    const next = removeBoardPill({ filters, tagNames }, pill);
    setFilters(next.filters);
    setTagNames(next.tagNames);
    if (pill.key === "q") setSearchInput("");
  };

  const pills = boardPills(filters, tagNames);
  const hasActive = hasActiveFilters(filters, tagNames) || searchInput.trim() !== "";
  const total = facetsStale || generalCountsStale ? undefined : knownTotal(filters, tagNames, facets?.total, generalCounts);
  const generalTotal = generalQuery.enabled ? general.data?.pages[general.data.pages.length - 1]?.total : undefined;
  const generalLeft = generalTotal === undefined ? undefined : generalTotal - generalPosts.length;
  const tiles = typeTiles(facets, filters.types, allTypesGeneralCount(filters, tagNames, generalCounts));
  // A different set of types means a different set of places, so the picked places are dropped.
  const pickTile = (key: string) => {
    const type = facets?.types.find((t) => t.key === key)?.key;
    if (key === "all") update({ types: [], dests: [] });
    else if (type) update({ types: toggleValue(filters.types, type), dests: [] });
  };

  return (
    <div className="flex flex-col gap-[18px]">
      <GradientTiles label="Holiday type" tiles={tiles} onPick={pickTile} />

      <div className="flex flex-col items-start gap-5 lg:flex-row">
        <SocialFilterPanel
          filters={filters}
          onChange={update}
          tagNames={tagNames}
          onTagNamesChange={setTagNames}
          tagSearch={tagSearch}
          onTagSearchChange={setTagSearch}
          statuses={statusOptions(filters.status, boardStatusCounts(filters, tagNames, facets, generalCounts))}
          destValues={facets?.dests}
          destSearch={destSearch}
          onDestSearchChange={setDestSearch}
          pickedTypeLabels={filters.types.map((type) => COMMUNITY_REGION_LABELS[type])}
          hasActive={hasActive}
          onClearAll={clearFilters}
        />

        <section aria-labelledby="social-results" className="flex min-w-0 flex-1 flex-col gap-3.5 self-stretch">
          <div className="flex flex-wrap items-center gap-2.5">
            <BoardSearchBox label="Search social posts" placeholder="Search title, hotel, destination" value={searchInput} onChange={setSearchInput} testId="input-search-social-posts" />
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <h2 id="social-results" className="m-0 mr-2 text-[16px] font-semibold" data-testid="text-result-count">
              {isLoading || isError ? "Posts" : resultHeading(total, items.length)}
            </h2>
            {pills.map((pill) => (
              <RemovablePill key={`${pill.key}:${pill.value}`} label={pill.label} ariaLabel={pill.aria} onRemove={() => removePill(pill)} testId={`pill-${pill.key}-${pill.value}`} />
            ))}
          </div>

          {isLoading ? (
            <div className="flex justify-center py-20"><Spinner className="h-8 w-8" /></div>
          ) : isError ? (
            <p className="py-16 text-center text-sm font-medium text-red-600">Failed to load posts. Please try refreshing the page.</p>
          ) : items.length === 0 ? (
            hasActiveFilters(filters, tagNames) ? (
              <EmptyResults
                title="No posts match these filters"
                hint={pills.length > 1 ? "Try removing one of the filters above." : "Try another status, date or holiday type."}
                onClear={clearFilters}
                testId="empty-social-posts"
              />
            ) : (
              <EmptyResults title="No social posts yet" hint="Create one from a quote and Luna writes the first draft." testId="empty-social-posts" />
            )
          ) : (
            <div className={BOARD_GRID}>
              {items.map((item) => item.kind === "general" ? (
                <GeneralPostCard
                  key={item.key}
                  post={item.post}
                  busy={actions.busyQuoteId === item.post.id}
                  onEdit={editor.openGeneral}
                  onMoveToDrafts={(post) => void actions.moveGeneralToDrafts(post.id)}
                  onDelete={(post) => void actions.deleteGeneralPost(post.id)}
                />
              ) : (
                <SocialPostCard
                  key={item.key}
                  quote={item.quote}
                  isGenerating={editor.generatingQuoteId === item.quote.id}
                  busy={actions.busyQuoteId === item.quote.id}
                  onEdit={editor.openEditor}
                  onGenerate={editor.generate}
                  onSchedule={openSchedule}
                  onTogglePortal={actions.togglePortal}
                  onToggleFeatured={actions.toggleFeatured}
                  onMoveToDrafts={actions.moveToDrafts}
                  onDelete={actions.deletePost}
                />
              ))}
            </div>
          )}

          {generalQuery.enabled && general.isError && (
            <p className="text-center text-[12px] text-[#4B5563]" data-testid="text-general-posts-error">General posts could not be loaded. The other posts are shown.</p>
          )}

          {!isLoading && !isError && hasMore && (
            <ShowMoreFooter
              progress={total === undefined ? undefined : { text: shownText(items.length, total), percent: shownPercent(items.length, total) }}
              label={moreLabel({ total, shown: items.length, generalLeft, pageSize: PAGE_SIZE })}
              busy={isFetchingMore}
              onClick={loadMore}
            />
          )}
        </section>
      </div>

      <SocialPostEditorDialog {...editor.editorProps} />
      {schedule.target && (
        <SchedulePostDialog
          quote={schedule.target.quote}
          deal={schedule.target.deal}
          mode={schedule.target.mode}
          open={schedule.open}
          onOpenChange={schedule.onOpenChange}
        />
      )}
      <CreatePostMenu open={createOpen} onOpenChange={onCreateOpenChange} onGenerate={editor.generate} onCreateGeneral={editor.openNewGeneral} />
    </div>
  );
}
