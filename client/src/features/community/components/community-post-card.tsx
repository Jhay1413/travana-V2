import { Link } from "wouter";
import { CheckCircle2, EyeOff, ExternalLink, Pencil, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { cn } from "@/lib/utils";
import { addDisabledReason, addedOpenLink } from "../lib/add-result";
import { communityCardFields, communityCover, communityPriceLabel, communitySubtitle, safeDealUrl } from "../lib/community-card";
import { HIDDEN_BY_TRAVANA_LABEL, type DealFinderCardActions } from "../lib/deal-finder-card";
import type { CommunityPost } from "../types";

export interface CommunityPostCardProps {
  post: CommunityPost;
  isAdding?: boolean;
  /** Another card's add is running: this card's button is off too. */
  disabled?: boolean;
  onAdd?: (post: CommunityPost) => void;
  /** The deal finder board: Edit / Remove on their own deals instead of "Add to social posts". */
  dealFinder?: { actions: DealFinderCardActions; onEdit: (post: CommunityPost) => void; onRemove: (post: CommunityPost) => void };
}

const BAR = "flex items-center gap-2 rounded-xl text-[13px]";
const ACTION = "inline-flex h-[30px] items-center gap-1.5 whitespace-nowrap rounded-[10px] border px-3 text-[12.5px] font-semibold disabled:opacity-60";

/** Card of a platform-wide deal: same shell as a Social Posts quote card, with "Add to social posts" where that one has "Generate post". */
export function CommunityPostCard({ post, isAdding = false, disabled = false, onAdd, dealFinder }: CommunityPostCardProps) {
  const cover = communityCover(post);
  const dealUrl = safeDealUrl(post.dealUrl);
  const openLink = addedOpenLink(post);
  const noAddReason = addDisabledReason(post);

  return (
    <article className="flex flex-col overflow-hidden rounded-2xl border border-social-border bg-card text-card-foreground shadow-[0_1px_2px_rgba(30,41,59,.05)]" data-testid={`card-community-post-${post.id}`}>
      <div className="relative h-[174px] overflow-hidden bg-social-page">
        <img src={cover ?? "/images/default-hotel.jpg"} alt={post.title || "Deal image"} className="h-full w-full object-cover" />
        {dealFinder?.actions.hiddenByTravana && (
          <span className="absolute right-3 top-3 inline-flex items-center gap-[5px] whitespace-nowrap rounded-full bg-[#FEF3C7] px-2.5 py-[3px] text-[11.5px] font-semibold text-[#92400E]" data-testid={`badge-hidden-${post.id}`}>
            <EyeOff className="h-3 w-3" />
            {HIDDEN_BY_TRAVANA_LABEL}
          </span>
        )}
        {post.tourOperator && (
          <span className="absolute left-3 top-3 inline-flex items-center gap-[5px] whitespace-nowrap rounded-full bg-white/95 px-2.5 py-[3px] text-[11.5px] font-semibold text-[#1F2937]">{post.tourOperator}</span>
        )}
      </div>

      <div className="flex flex-1 flex-col gap-[11px] px-4 py-3.5">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <h3 className="truncate text-[15px] font-semibold" data-testid={`text-title-${post.id}`}>{post.title || "Untitled"}</h3>
            <p className="mt-0.5 truncate text-[12.5px] text-social-muted">{communitySubtitle(post)}</p>
          </div>
          <span className="shrink-0 whitespace-nowrap rounded-full bg-social-navy-ink px-3 py-1 text-[12.5px] font-semibold text-white" data-testid={`badge-price-${post.id}`}>
            {communityPriceLabel(post)}
          </span>
        </div>

        <dl className="grid grid-cols-2 gap-x-3 gap-y-2">
          {communityCardFields(post).map((field) => (
            <div key={field.label} className="min-w-0">
              <dt className="text-[11px] text-social-muted">{field.label}</dt>
              <dd className="truncate text-[12.5px] font-semibold">{field.value}</dd>
            </div>
          ))}
        </dl>

        <div className="mt-auto flex flex-col gap-[11px]">
          {dealFinder ? (
            dealFinder.actions.canEdit && (
              <div className={cn(BAR, "justify-between border-[1.5px] border-dashed border-[#C9D2DF] py-1.5 pl-3 pr-1.5 text-social-muted dark:border-border")}>
                <span>Your deal</span>
                <span className="flex gap-1.5">
                  <button type="button" onClick={() => dealFinder.onEdit(post)} className={cn(ACTION, "border-social-border bg-card text-foreground")} data-testid={`button-edit-deal-${post.id}`}>
                    <Pencil className="h-3 w-3" />
                    Edit
                  </button>
                  {dealFinder.actions.canRemove && (
                    <button type="button" onClick={() => dealFinder.onRemove(post)} className={cn(ACTION, "border-[#FECACA] bg-[#FEF2F2] text-[#B91C1C]")} data-testid={`button-remove-deal-${post.id}`}>
                      <Trash2 className="h-3 w-3" />
                      Remove
                    </button>
                  )}
                </span>
              </div>
            )
          ) : openLink ? (
            <Link
              href={openLink}
              aria-label="Added, open the post"
              className={cn(
                BAR,
                "w-full cursor-pointer border border-[#A7F3D0] bg-[#ECFDF5] px-3 py-[9px] text-left text-[#065F46] transition-colors hover:bg-[#D1FAE5] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 focus-visible:ring-offset-1 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-200",
              )}
              data-testid={`link-open-added-${post.id}`}
            >
              <CheckCircle2 className="h-4 w-4 text-[#047857] dark:text-emerald-300" />
              <span className="font-semibold">Added · Open</span>
            </Link>
          ) : (
            <div className={cn(BAR, "justify-between border-[1.5px] border-dashed border-[#C9D2DF] py-1.5 pl-3 pr-1.5 text-social-muted dark:border-border")}>
              <span>Not added</span>
              <button
                type="button"
                disabled={isAdding || disabled || !!noAddReason}
                title={noAddReason ?? undefined}
                onClick={() => onAdd?.(post)}
                className={cn(ACTION, "border-social-orange bg-[#FFFBEB] text-[#92400E] dark:bg-amber-950/40 dark:text-amber-200")}
                data-testid={`button-add-to-social-${post.id}`}
              >
                {isAdding && <Spinner className="h-3 w-3" />}
                {noAddReason ?? "Add to social posts"}
              </button>
            </div>
          )}

          {dealUrl && (
            <Button asChild variant="outline" className="inline-flex h-[38px] items-center justify-center gap-2 rounded-[10px] border-social-border bg-card text-[13px] font-semibold" data-testid={`link-view-deal-${post.id}`}>
              <a href={dealUrl} target="_blank" rel="noopener noreferrer">
                <ExternalLink className="h-4 w-4" />
                View deal
              </a>
            </Button>
          )}
        </div>
      </div>
    </article>
  );
}
