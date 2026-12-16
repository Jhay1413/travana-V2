import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useLocation } from "wouter";
import { Users } from "lucide-react";
import { Spinner } from "@/components/ui/spinner";
import { useToast } from "@/hooks/use-toast";
import { errorMessage, scheduleDeepLink } from "@/features/social";
import { useAddToSocial, useCommunityPostsInfinite } from "../api/use-community-queries";
import { addResultToast } from "../lib/add-result";
import {
  DEFAULT_COMMUNITY_FILTERS,
  hasActiveCommunityFilters,
  parseCommunityFilters,
  serialiseCommunityFilters,
  type CommunityFilters,
} from "../lib/community-filters";
import type { CommunityPost } from "../types";
import { CommunityPostCard } from "./community-post-card";
import { CommunityToolbar } from "./community-toolbar";

const PAGE_SIZE = 24;

export interface CommunityGridProps {
  /** Receives "24 deals" for the page header. */
  onCountsChange?: (line: string) => void;
}

export function CommunityGrid({ onCountsChange }: CommunityGridProps) {
  const [, setLocation] = useLocation();
  const { toast } = useToast();
  // Read once on mount: the URL is the persisted copy, the state below the live one.
  const [initial] = useState<CommunityFilters>(() => parseCommunityFilters(window.location.search));
  const [filters, setFilters] = useState<CommunityFilters>(initial);
  const [searchInput, setSearchInput] = useState(initial.q);
  const [destinationInput, setDestinationInput] = useState(initial.destination);
  const [addingId, setAddingId] = useState<string | null>(null);
  const loadMoreRef = useRef<HTMLDivElement>(null);
  const addToSocial = useAddToSocial();

  // Debounce the two text boxes into the filters (400ms).
  useEffect(() => {
    const timer = setTimeout(() => {
      setFilters((f) => {
        const q = searchInput.trim();
        const destination = destinationInput.trim();
        return f.q === q && f.destination === destination ? f : { ...f, q, destination };
      });
    }, 400);
    return () => clearTimeout(timer);
  }, [searchInput, destinationInput]);

  // Mirror the filters into the URL (replace, so Back doesn't step through every tweak).
  useEffect(() => {
    const next = serialiseCommunityFilters(filters);
    if (next === window.location.search.replace(/^[?]/, "")) return;
    setLocation(`${window.location.pathname}${next ? `?${next}` : ""}`, { replace: true });
  }, [filters, setLocation]);

  const query = useMemo(
    () => ({ pageSize: PAGE_SIZE, search: filters.q || undefined, destination: filters.destination || undefined, added: filters.added }),
    [filters],
  );
  const { data, isLoading, isError, fetchNextPage, hasNextPage, isFetchingNextPage } = useCommunityPostsInfinite(query);
  const posts = useMemo(() => {
    const seen = new Set<string>();
    return (data?.pages.flatMap((page) => page.items) ?? []).filter((post) => !seen.has(post.id) && !!seen.add(post.id));
  }, [data]);
  const total = data?.pages[0]?.total;

  const countsLine = total === undefined ? "" : `${total} ${total === 1 ? "deal" : "deals"}`;
  useEffect(() => onCountsChange?.(countsLine), [countsLine, onCountsChange]);

  const hasMore = !!hasNextPage;
  const loadMore = useCallback(() => void fetchNextPage(), [fetchNextPage]);
  useEffect(() => {
    const node = loadMoreRef.current;
    if (!node || !hasMore || isFetchingNextPage) return;
    const observer = new IntersectionObserver((entries) => { if (entries[0].isIntersecting) loadMore(); }, { threshold: 0.1 });
    observer.observe(node);
    return () => observer.disconnect();
  }, [hasMore, isFetchingNextPage, loadMore, posts.length]);

  // The server makes the General post and its text; the user then goes straight to scheduling it on Social Posts.
  const handleAdd = async (post: CommunityPost) => {
    if (addingId) return;
    setAddingId(post.id);
    try {
      const result = await addToSocial.mutateAsync(post.id);
      const notice = addResultToast(result);
      if (notice) toast(notice);
      setLocation(scheduleDeepLink(result.postId));
    } catch (err) {
      toast({ title: "Could not add this deal", description: errorMessage(err, "Try again."), variant: "destructive" });
    } finally {
      setAddingId(null);
    }
  };

  const clearFilters = () => {
    setFilters(DEFAULT_COMMUNITY_FILTERS);
    setSearchInput("");
    setDestinationInput("");
  };

  return (
    <div className="flex flex-col gap-3.5">
      <CommunityToolbar
        search={searchInput}
        onSearchChange={setSearchInput}
        destination={destinationInput}
        onDestinationChange={setDestinationInput}
        added={filters.added}
        onAddedChange={(added) => setFilters((f) => ({ ...f, added }))}
      />

      {isLoading ? (
        <div className="flex justify-center py-20"><Spinner className="h-8 w-8" /></div>
      ) : isError ? (
        <p className="py-16 text-center text-sm font-medium text-red-600">Failed to load community deals. Please try refreshing the page.</p>
      ) : posts.length === 0 ? (
        <div className="rounded-2xl border border-social-border bg-card p-12 text-center" data-testid="empty-community-posts">
          <Users className="mx-auto mb-3 h-10 w-10 text-social-muted" />
          {hasActiveCommunityFilters(filters) ? (
            <>
              <p className="text-sm font-semibold">No deals match these filters</p>
              <button type="button" onClick={clearFilters} className="mt-2 text-sm font-medium text-social-orange-text hover:underline">
                Clear filters
              </button>
            </>
          ) : (
            <p className="text-sm font-semibold">No community deals yet.</p>
          )}
        </div>
      ) : (
        <div className="grid gap-4 [grid-template-columns:repeat(auto-fill,minmax(290px,1fr))]">
          {posts.map((post) => (
            <CommunityPostCard key={post.id} post={post} isAdding={addingId === post.id} disabled={addingId !== null} onAdd={(p) => void handleAdd(p)} />
          ))}
        </div>
      )}

      {!isError && !isLoading && (hasMore || posts.length > 0) && (
        <div ref={loadMoreRef} className="flex items-center justify-center py-8 text-sm text-social-muted">
          {isFetchingNextPage ? <Spinner className="h-5 w-5" /> : !hasMore ? "No more deals to load" : null}
        </div>
      )}
    </div>
  );
}
