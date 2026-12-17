import { useMemo, useState } from "react";
import { useLocation } from "wouter";
import { useToast } from "@/hooks/use-toast";
import { errorMessage } from "@/features/social";
import { useAddToSocial, useCommunityPostsInfinite } from "../api/use-community-queries";
import { addResultLink, addResultToasts } from "../lib/add-result";
import { PAGE_SIZE } from "../lib/community-feed";
import { StaffCardAction } from "./community-card-actions";
import { CommunityFeedLayout } from "./community-feed-layout";
import { CommunityPostCard, type FeedCardPost } from "./community-post-card";
import { useFeedFilters } from "./use-feed-filters";

/** The agency board: every card has "Add to Social Posts" (then "Added ✓"), nothing else. */
export function CommunityGrid() {
  const [, setLocation] = useLocation();
  const { toast } = useToast();
  const { filters, update, searchInput, setSearchInput } = useFeedFilters();
  const [addingId, setAddingId] = useState<string | null>(null);
  const addToSocial = useAddToSocial();

  const query = useMemo(() => ({ pageSize: PAGE_SIZE, ...filters }), [filters]);
  const { data, isLoading, isError, isPlaceholderData, fetchNextPage, hasNextPage, isFetchingNextPage } = useCommunityPostsInfinite(query);
  const first = data?.pages[0];
  const posts = useMemo(() => {
    const seen = new Set<string>();
    return (data?.pages.flatMap((page) => page.items) ?? []).filter((post) => !seen.has(post.id) && !!seen.add(post.id));
  }, [data]);

  // The server makes the social quote and its text; the user then goes straight to scheduling it on Social Posts.
  const handleAdd = async (post: FeedCardPost) => {
    if (addingId) return;
    setAddingId(post.id);
    try {
      const result = await addToSocial.mutateAsync(post.id);
      for (const notice of addResultToasts(result)) toast(notice);
      setLocation(addResultLink(result));
    } catch (err) {
      toast({ title: "Could not add this deal", description: errorMessage(err, "Try again."), variant: "destructive" });
    } finally {
      setAddingId(null);
    }
  };

  return (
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
          footer={<StaffCardAction post={post} isAdding={addingId === post.id} disabled={addingId !== null} onAdd={(p) => void handleAdd(p)} />}
        />
      )}
    />
  );
}
