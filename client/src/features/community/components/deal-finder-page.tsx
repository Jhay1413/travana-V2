import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Plus, Search, Users } from "lucide-react";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { useToast } from "@/hooks/use-toast";
import { requestErrorMessage } from "@/lib/request-error";
import { cn } from "@/lib/utils";
import { MAX_SEARCH_LENGTH } from "../api/deal-finder.api";
import { useDealFinderPostsInfinite, useRemoveDealFinderPost } from "../api/use-deal-finder-queries";
import { dealFinderCardActions, removeConfirmCopy, removedToast } from "../lib/deal-finder-card";
import { DEAL_FINDER_OWNER_OPTIONS } from "../lib/deal-finder-filters";
import type { CommunityPost, DealFinderFeedItem, DealFinderOwner } from "../types";
import { CommunityDealDialog } from "./community-deal-dialog";
import { CommunityPostCard } from "./community-post-card";

const PAGE_SIZE = 24;
const BOX = "flex h-10 max-w-full items-center gap-2 rounded-[10px] border border-social-border bg-card px-3 text-[13px]";

/** A feed item as the shared card expects it (no agency "added" state on this board). */
function asCardPost(item: DealFinderFeedItem): CommunityPost {
  return { ...item, addedPostId: null, addedQuoteId: null };
}

/** Community Posts for a deal finder: every active deal read-only, their own with Edit / Remove, and Add deal. */
export function DealFinderPage() {
  const { toast } = useToast();
  const [searchInput, setSearchInput] = useState("");
  const [search, setSearch] = useState("");
  const [owner, setOwner] = useState<DealFinderOwner>("all");
  // undefined = closed, null = adding, a string = editing that deal.
  const [dialogFor, setDialogFor] = useState<string | null | undefined>(undefined);
  const [removing, setRemoving] = useState<DealFinderFeedItem | null>(null);
  const loadMoreRef = useRef<HTMLDivElement>(null);
  const removePost = useRemoveDealFinderPost();

  // Debounce the search box into the query (400ms), like the staff board.
  useEffect(() => {
    const timer = setTimeout(() => setSearch(searchInput.trim()), 400);
    return () => clearTimeout(timer);
  }, [searchInput]);

  const query = useMemo(() => ({ pageSize: PAGE_SIZE, search: search || undefined, owner }), [search, owner]);
  const { data, isLoading, isError, fetchNextPage, hasNextPage, isFetchingNextPage } = useDealFinderPostsInfinite(query);
  const items = useMemo(() => {
    const seen = new Set<string>();
    return (data?.pages.flatMap((page) => page.items) ?? []).filter((item) => !seen.has(item.id) && !!seen.add(item.id));
  }, [data]);
  const total = data?.pages[0]?.total;
  const countsLine = total === undefined ? "" : `${total} ${total === 1 ? "deal" : "deals"}`;

  const hasMore = !!hasNextPage;
  const loadMore = useCallback(() => void fetchNextPage(), [fetchNextPage]);
  useEffect(() => {
    const node = loadMoreRef.current;
    if (!node || !hasMore || isFetchingNextPage) return;
    const observer = new IntersectionObserver((entries) => { if (entries[0].isIntersecting) loadMore(); }, { threshold: 0.1 });
    observer.observe(node);
    return () => observer.disconnect();
  }, [hasMore, isFetchingNextPage, loadMore, items.length]);

  const confirmRemove = async () => {
    if (!removing) return;
    const target = removing;
    try {
      const result = await removePost.mutateAsync(target.id);
      toast(removedToast(result.status));
    } catch (err) {
      toast({ title: "Could not remove the deal", description: requestErrorMessage(err, "Try again."), variant: "destructive" });
    } finally {
      setRemoving(null);
    }
  };

  const copy = removeConfirmCopy(removing?.title);

  return (
    <div className="flex flex-col gap-3.5 text-[14px] leading-[1.5]">
      <div className="flex flex-wrap items-center gap-3">
        <div className="min-w-[220px] flex-1">
          <h1 className="text-[24px] font-semibold leading-[1.2]" data-testid="text-community-title">
            Community Posts
          </h1>
          <p className="mt-0.5 min-h-4 text-[12px] text-social-muted" data-testid="text-community-counts">
            {countsLine}
          </p>
        </div>
        <Button
          type="button"
          onClick={() => setDialogFor(null)}
          className="h-10 gap-2 rounded-[10px] border border-social-orange bg-social-orange px-[18px] text-[14px] font-semibold text-[#1F2937] hover:bg-social-orange-text"
          data-testid="button-add-deal"
        >
          <Plus className="h-4 w-4" />
          Add deal
        </Button>
      </div>

      <div className="flex flex-wrap items-center gap-2.5">
        <label className={cn(BOX, "w-[300px]")}>
          <Search className="h-4 w-4 shrink-0 text-[#8A94A6]" />
          <input
            type="search"
            value={searchInput}
            onChange={(e) => setSearchInput(e.target.value)}
            placeholder="Search title, hotel, destination"
            aria-label="Search community posts"
            maxLength={MAX_SEARCH_LENGTH}
            className="min-w-0 flex-1 bg-transparent text-[13px] text-foreground outline-none placeholder:text-[#8A94A6]"
            data-testid="input-search-community-posts"
          />
        </label>
        <span className="flex-1" />
        <div className="flex gap-2" role="group" aria-label="Whose deals">
          {DEAL_FINDER_OWNER_OPTIONS.map((option) => {
            const active = option.value === owner;
            return (
              <button
                key={option.value}
                type="button"
                aria-pressed={active}
                onClick={() => setOwner(option.value)}
                className={cn(
                  "whitespace-nowrap rounded-full border px-3.5 py-1.5 text-[12px] font-semibold transition-colors",
                  active
                    ? "border-[#1F2937] bg-[#1F2937] text-white dark:border-foreground dark:bg-foreground dark:text-background"
                    : "border-social-border bg-card text-social-muted hover:bg-social-page",
                )}
                data-testid={`chip-deal-owner-${option.value}`}
              >
                {option.label}
              </button>
            );
          })}
        </div>
      </div>

      {isLoading ? (
        <div className="flex justify-center py-20"><Spinner className="h-8 w-8" /></div>
      ) : isError ? (
        <p className="py-16 text-center text-sm font-medium text-red-600">Failed to load community deals. Please try refreshing the page.</p>
      ) : items.length === 0 ? (
        <div className="rounded-2xl border border-social-border bg-card p-12 text-center" data-testid="empty-community-posts">
          <Users className="mx-auto mb-3 h-10 w-10 text-social-muted" />
          <p className="text-sm font-semibold">
            {search ? "No deals match this search" : owner === "mine" ? "You have not added any deals yet." : "No community deals yet."}
          </p>
        </div>
      ) : (
        <div className="grid gap-4 [grid-template-columns:repeat(auto-fill,minmax(290px,1fr))]">
          {items.map((item) => (
            <CommunityPostCard
              key={item.id}
              post={asCardPost(item)}
              dealFinder={{
                actions: dealFinderCardActions(item),
                onEdit: () => setDialogFor(item.id),
                onRemove: () => setRemoving(item),
              }}
            />
          ))}
        </div>
      )}

      {!isError && !isLoading && (hasMore || items.length > 0) && (
        <div ref={loadMoreRef} className="flex items-center justify-center py-8 text-sm text-social-muted">
          {isFetchingNextPage ? <Spinner className="h-5 w-5" /> : !hasMore ? "No more deals to load" : null}
        </div>
      )}

      {dialogFor !== undefined && <CommunityDealDialog editId={dialogFor} onClose={() => setDialogFor(undefined)} />}

      <AlertDialog open={removing !== null} onOpenChange={(open) => { if (!open && !removePost.isPending) setRemoving(null); }}>
        <AlertDialogContent data-testid="remove-deal-confirm">
          <AlertDialogHeader>
            <AlertDialogTitle>{copy.title}</AlertDialogTitle>
            <AlertDialogDescription>{copy.body}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={removePost.isPending} data-testid="remove-deal-cancel">Cancel</AlertDialogCancel>
            <AlertDialogAction
              disabled={removePost.isPending}
              onClick={(e) => {
                e.preventDefault();
                void confirmRemove();
              }}
              data-testid="remove-deal-confirm-button"
            >
              Remove deal
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
