import { Link } from "wouter";
import { Spinner } from "@/components/ui/spinner";
import { cn } from "@/lib/utils";
import { addDisabledReason, addedOpenLink } from "../lib/add-result";
import type { FeedCardPost } from "./community-post-card";

const BUTTON = "flex min-h-[38px] flex-1 items-center justify-center gap-1.5 whitespace-nowrap rounded-[10px] px-3 text-[12px] font-bold";
const FOCUS = "focus-visible:outline focus-visible:outline-[3px] focus-visible:outline-offset-2 focus-visible:outline-[#F59E0B]";

export interface StaffCardActionProps {
  post: FeedCardPost;
  /** This deal's add is running (other cards stay clickable). */
  isAdding: boolean;
  onAdd: (post: FeedCardPost) => void;
  /** Adds the "View details" button beside the add button. */
  onViewDetails?: (post: FeedCardPost) => void;
}

/** An agency's only button: "Add to Social Posts", then "Added ✓" (opens that shop's quote). No Edit. */
export function StaffCardAction({ post, isAdding, onAdd, onViewDetails }: StaffCardActionProps) {
  return (
    <>
      {onViewDetails && (
        <button
          type="button"
          onClick={() => onViewDetails(post)}
          className={cn(BUTTON, FOCUS, "cursor-pointer border border-[#CBD5E1] bg-white font-semibold text-[#1F2937] hover:bg-[#F1F4F8]")}
          data-testid={`button-view-details-${post.id}`}
        >
          View details
        </button>
      )}
      <AddAction post={post} isAdding={isAdding} onAdd={onAdd} />
    </>
  );
}

function AddAction({ post, isAdding, onAdd }: Omit<StaffCardActionProps, "onViewDetails">) {
  const openLink = addedOpenLink(post);
  if (openLink) {
    return (
      <Link
        href={openLink}
        aria-label="Added, open the post"
        className={cn(BUTTON, FOCUS, "border border-[#A7F3D0] bg-[#ECFDF5] text-[#047857] hover:bg-[#D1FAE5]")}
        data-testid={`link-open-added-${post.id}`}
      >
        Added ✓
      </Link>
    );
  }
  const noAddReason = addDisabledReason(post);
  return (
    <button
      type="button"
      disabled={isAdding || !!noAddReason}
      aria-busy={isAdding || undefined}
      title={noAddReason ?? undefined}
      onClick={() => onAdd(post)}
      className={cn(
        BUTTON,
        FOCUS,
        "cursor-pointer disabled:cursor-not-allowed",
        noAddReason ? "border border-[#E3E8EF] bg-[#F1F4F8] text-[#6B7280]" : "border-0 bg-[#F59E0B] text-[#1F2D44] disabled:opacity-60",
      )}
      data-testid={`button-add-to-social-${post.id}`}
    >
      {isAdding && <Spinner className="h-3 w-3" />}
      {noAddReason ?? (isAdding ? "Adding…" : "Add to Social Posts")}
    </button>
  );
}

export interface DealFinderCardActionProps {
  canEdit: boolean;
  canRemove: boolean;
  postId: string;
  onEdit: () => void;
  onRemove: () => void;
}

/** A deal finder's own deal: Edit post (opens the deal form) and Remove. Other people's deals have no footer buttons. */
export function DealFinderCardAction({ canEdit, canRemove, postId, onEdit, onRemove }: DealFinderCardActionProps) {
  if (!canEdit) return null;
  return (
    <>
      <button
        type="button"
        onClick={onEdit}
        className={cn(BUTTON, FOCUS, "cursor-pointer border border-[#CBD5E1] bg-white font-semibold text-[#1F2937]")}
        data-testid={`button-edit-deal-${postId}`}
      >
        Edit post
      </button>
      {canRemove && (
        <button
          type="button"
          onClick={onRemove}
          className={cn(BUTTON, FOCUS, "cursor-pointer border border-[#FECACA] bg-[#FEF2F2] text-[#B91C1C]")}
          data-testid={`button-remove-deal-${postId}`}
        >
          Remove
        </button>
      )}
    </>
  );
}
