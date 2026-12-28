import { useMemo, useState } from "react";
import { useToast } from "@/hooks/use-toast";
import { errorMessage } from "@/features/social";
import { useAddToSocial, useCommunityPostsInfinite } from "../api/use-community-queries";
import { addResultToasts } from "../lib/add-result";
import { PAGE_SIZE } from "../lib/community-feed";
import { StaffCardAction } from "./community-card-actions";
import { CommunityDetailsDialog } from "./community-details-dialog";
import { CommunityFeedLayout } from "./community-feed-layout";
import { CommunityPostCard, type FeedCardPost } from "./community-post-card";
import { useFeedFilters } from "./use-feed-filters";

/** The agency board: every card has "Add to Social Posts" (then "Added ✓"), nothing else. */
export function CommunityGrid() {
  const { toast } = useToast();
  const { filters, update, searchInput, setSearchInput } = useFeedFilters();
  // Every deal being added right now: each card has its own loader and the others stay clickable, so several can be added at once.
  const [addingIds, setAddingIds] = useState<ReadonlySet<string>>(() => new Set());
  const [detailsId, setDetailsId] = useState<string | null>(null);
  const addToSocial = useAddToSocial();

  const query = useMemo(() => ({ pageSize: PAGE_SIZE, ...filters }), [filters]);
  const { data, isLoading, isError, isPlaceholderData, fetchNextPage, hasNextPage, isFetchingNextPage } = useCommunityPostsInfinite(query);
  const first = data?.pages[0];
  const posts = useMemo(() => {
    const seen = new Set<string>();
    return (data?.pages.flatMap((page) => page.items) ?? []).filter((post) => !seen.has(post.id) && !!seen.add(post.id));
  }, [data]);

  // The popup shows the live list row, so its button flips to "Added" after an add and the page stays put.
  const detailsPost = detailsId ? (posts.find((post) => post.id === detailsId) ?? null) : null;

  // The server makes the social quote and its text. The user stays on the board: a toast confirms it and the card turns to "Added".
  const handleAdd = async (post: FeedCardPost) => {
    if (addingIds.has(post.id)) return;
    setAddingIds((ids) => new Set(ids).add(post.id));
    try {
      const result = await addToSocial.mutateAsync(post.id);
      for (const notice of addResultToasts(result, post.title)) toast(notice);
    } catch (err) {
      toast({ title: "Could not add this deal", description: errorMessage(err, "Try again."), variant: "destructive" });
    } finally {
      setAddingIds((ids) => {
        const next = new Set(ids);
        next.delete(post.id);
        return next;
      });
    }
  };

  return (
    <>
    <CommunityFeedLayout
      filters={filters}
      onFiltersChange={update}
      searchInput={searchInput}
      onSearchInputChange={setSearchInput}
      facets={first?.facets ?? undefined}
      summary={first?.summary ?? undefined}
      total={first?.total ?? 0}
      items={posts}
      isLoading={isLoading}
      isError={isError}
      hasMore={!!hasNextPage}
      isFetchingMore={isFetchingNextPage || isPlaceholderData}
      onShowMore={() => void fetchNextPage()}
      renderCard={(post) => (
        <CommunityPostCard
          post={post}
          onOpen={(p) => setDetailsId(p.id)}
          footer={
            <StaffCardAction
              post={post}
              isAdding={addingIds.has(post.id)}
              onAdd={(p) => void handleAdd(p)}
              onViewDetails={(p) => setDetailsId(p.id)}
            />
          }
        />
      )}
    />
    <CommunityDetailsDialog
      post={detailsPost}
      isAdding={detailsPost !== null && addingIds.has(detailsPost.id)}
      onAdd={(p) => void handleAdd(p)}
      onClose={() => setDetailsId(null)}
    />
    </>
  );
}
