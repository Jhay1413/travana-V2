import { useMemo, useState } from "react";
import { Plus } from "lucide-react";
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
import { useToast } from "@/hooks/use-toast";
import { requestErrorMessage } from "@/lib/request-error";
import { cn } from "@/lib/utils";
import { useDealFinderPostsInfinite, useRemoveDealFinderPost } from "../api/use-deal-finder-queries";
import { PAGE_SIZE } from "../lib/community-feed";
import { dealFinderCardActions, removeConfirmCopy, removedToast } from "../lib/deal-finder-card";
import { DEAL_FINDER_OWNER_OPTIONS } from "../lib/deal-finder-filters";
import type { DealFinderFeedItem } from "../types";
import { DealFinderCardAction } from "./community-card-actions";
import { CommunityDealDialog } from "./community-deal-dialog";
import { CommunityFeedLayout } from "./community-feed-layout";
import { CommunityPostCard } from "./community-post-card";
import { useFeedFilters } from "./use-feed-filters";

/** Community posts for a deal finder: the same feed and filters as an agency, plus Add deal, All / Mine, Edit post and Remove. */
export function DealFinderPage() {
  const { toast } = useToast();
  const { filters, update, searchInput, setSearchInput } = useFeedFilters();
  const owner = filters.owner;
  // undefined = closed, null = adding, a string = editing that deal.
  const [dialogFor, setDialogFor] = useState<string | null | undefined>(undefined);
  const [removing, setRemoving] = useState<DealFinderFeedItem | null>(null);
  const removePost = useRemoveDealFinderPost();

  const query = useMemo(() => ({ pageSize: PAGE_SIZE, ...filters }), [filters]);
  const { data, isLoading, isError, isPlaceholderData, fetchNextPage, hasNextPage, isFetchingNextPage } = useDealFinderPostsInfinite(query);
  const first = data?.pages[0];
  const items = useMemo(() => {
    const seen = new Set<string>();
    return (data?.pages.flatMap((page) => page.items) ?? []).filter((item) => !seen.has(item.id) && !!seen.add(item.id));
  }, [data]);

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

  const toolbar = (
    <div className="flex flex-wrap items-center justify-between gap-3">
      <div className="flex gap-2" role="group" aria-label="Whose deals">
        {DEAL_FINDER_OWNER_OPTIONS.map((option) => {
          const active = option.value === owner;
          return (
            <button
              key={option.value}
              type="button"
              aria-pressed={active}
              onClick={() => update({ ...filters, owner: option.value })}
              className={cn(
                "min-h-9 cursor-pointer whitespace-nowrap rounded-full border px-3.5 text-[12px] font-semibold",
                "focus-visible:outline focus-visible:outline-[3px] focus-visible:outline-offset-2 focus-visible:outline-[#F59E0B]",
                active ? "border-[#1F2D44] bg-[#1F2D44] text-white" : "border-[#CBD5E1] bg-white text-[#1F2937]",
              )}
              data-testid={`chip-deal-owner-${option.value}`}
            >
              {option.label}
            </button>
          );
        })}
      </div>
      <Button
        type="button"
        onClick={() => setDialogFor(null)}
        className="h-11 gap-2 rounded-xl border-0 bg-[#F59E0B] px-[18px] text-[14px] font-bold text-[#1F2D44] hover:bg-[#D97706]"
        data-testid="button-add-deal"
      >
        <Plus className="h-4 w-4" />
        Add deal
      </Button>
    </div>
  );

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
        items={items}
        isLoading={isLoading}
        isError={isError}
        hasMore={!!hasNextPage}
        isFetchingMore={isFetchingNextPage || isPlaceholderData}
        onShowMore={() => void fetchNextPage()}
        toolbar={toolbar}
        renderCard={(item) => {
          const actions = dealFinderCardActions(item);
          return (
            <CommunityPostCard
              post={item}
              hiddenByTravana={actions.hiddenByTravana}
              footer={
                actions.canEdit ? (
                  <DealFinderCardAction
                    postId={item.id}
                    canEdit
                    canRemove={actions.canRemove}
                    onEdit={() => setDialogFor(item.id)}
                    onRemove={() => setRemoving(item)}
                  />
                ) : null
              }
            />
          );
        }}
      />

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
    </>
  );
}
