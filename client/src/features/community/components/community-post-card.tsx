import type { CSSProperties, ReactNode } from "react";
import { EyeOff } from "lucide-react";
import { cn } from "@/lib/utils";
import { communityCover, cssUrl } from "../lib/community-card";
import { avatarColour, cardFacts, cardTitle, gbpWhole, initials, posterLabel, postedAgo, regionColours } from "../lib/community-feed-view";
import { HIDDEN_BY_TRAVANA_LABEL } from "../lib/deal-finder-card";
import type { CommunityPost } from "../types";

/** What the card needs from a post: the staff feed and the deal finder feed both fit (the added ids are staff-only). */
export type FeedCardPost = Omit<CommunityPost, "addedPostId" | "addedQuoteId"> & { addedPostId?: string | null; addedQuoteId?: string | null };

export interface CommunityPostCardProps {
  post: FeedCardPost;
  /** The buttons at the bottom of the card: Add to Social Posts for an agency, Edit / Remove for a deal finder. */
  footer: ReactNode;
  /** Super Admin hid the owner's own deal: a badge on the art. */
  hiddenByTravana?: boolean;
  /** Opens the details popup: the photo and the headline become clickable when set. */
  onOpen?: (post: FeedCardPost) => void;
  /** For the "posted" text; defaults to now. */
  now?: Date;
}

/** The card's art: the deal's first photo under a dark gradient, else the holiday type's colour gradient. */
export function cardArtStyle(region: string, cover: string | null): CSSProperties {
  if (cover) {
    const url = cssUrl(cover);
    return { backgroundImage: `linear-gradient(180deg, rgba(15,27,46,.25) 0%, rgba(15,27,46,.7) 100%), url("${url}")`, backgroundSize: "cover", backgroundPosition: "center" };
  }
  const [from, to] = regionColours(region);
  return { background: `radial-gradient(circle at 85% 15%, rgba(255,255,255,.35), transparent 35%), linear-gradient(135deg, ${from}, ${to})` };
}

/** One post on the Community posts boards (design: art with place and price, poster, headline, caption, facts, buttons). */
export function CommunityPostCard({ post, footer, hiddenByTravana = false, onOpen, now }: CommunityPostCardProps) {
  const poster = posterLabel(post);
  const place = post.destination || post.country || post.title;
  const caption = post.caption?.trim();

  return (
    <article className="flex flex-col overflow-hidden rounded-[18px] border border-[#E3E8EF] bg-white text-[#1F2937]" data-testid={`card-community-post-${post.id}`}>
      <div
        className={cn("relative box-border flex h-[150px] flex-col justify-between p-3 text-white", onOpen && "cursor-pointer")}
        style={cardArtStyle(post.region, communityCover(post))}
        {...(onOpen ? { onClick: () => onOpen(post), "data-testid": `button-open-photo-${post.id}` } : {})}
      >
        <div className="flex items-start justify-between gap-1.5">
          <span className="rounded-full bg-white/[.92] px-2.5 py-[3px] text-[11px] font-semibold text-[#1F2937]" data-testid={`badge-type-${post.id}`}>
            {post.regionLabel}
          </span>
          <span className="flex items-center gap-1.5">
            {hiddenByTravana && (
              <span className="inline-flex items-center gap-1 rounded-full bg-[#FEF3C7] px-2.5 py-[3px] text-[11px] font-semibold text-[#92400E]" data-testid={`badge-hidden-${post.id}`}>
                <EyeOff className="h-3 w-3" />
                {HIDDEN_BY_TRAVANA_LABEL}
              </span>
            )}
            {post.isNew && (
              <span className="rounded-full bg-[#F59E0B] px-2.5 py-[3px] text-[11px] font-bold text-[#1F2D44]" data-testid={`badge-new-${post.id}`}>
                New
              </span>
            )}
          </span>
        </div>
        <div className="min-w-0 pr-[110px]">
          <div className="truncate text-[24px] font-bold leading-[1.1] [text-shadow:0_1px_8px_rgba(0,0,0,.25)]">{place}</div>
          {post.hotelName && <div className="truncate text-[12px] opacity-[.92]">{post.hotelName}</div>}
        </div>
        <span className="absolute bottom-3 right-3 rounded-xl bg-white px-2.5 py-1.5 text-right leading-[1.1] text-[#1F2937]">
          <span className="block text-[10px] text-[#4B5563]">from</span>
          <b className="text-[18px] font-bold" data-testid={`badge-price-${post.id}`}>{gbpWhole(post.pricePerPerson)}</b>
          <span className="block text-[10px] text-[#4B5563]">per person</span>
        </span>
      </div>

      <div className="flex flex-1 flex-col gap-2 px-3.5 pb-3.5 pt-3">
        <div className="flex items-center gap-2">
          <span
            aria-hidden="true"
            className="grid h-[30px] w-[30px] flex-none place-items-center rounded-full text-[11px] font-semibold text-white"
            style={{ background: avatarColour(poster) }}
          >
            {initials(poster)}
          </span>
          <div className="min-w-0 text-[12px] leading-[1.3]">
            <b className="block truncate font-semibold" data-testid={`text-poster-${post.id}`}>{poster}</b>
            <span className="block text-[#4B5563]">{postedAgo(post.createdAt, now)}</span>
          </div>
        </div>
        <h3 className="m-0 text-[15px] font-semibold leading-[1.3]" data-testid={`text-title-${post.id}`}>
          {onOpen ? (
            <button type="button" onClick={() => onOpen(post)} className="m-0 cursor-pointer border-0 bg-transparent p-0 text-left font-[inherit] text-inherit hover:underline">
              {cardTitle(post)}
            </button>
          ) : (
            cardTitle(post)
          )}
        </h3>
        {caption && <p className="m-0 text-[13px] leading-[1.45] text-[#374151]">{caption}</p>}
        <div className="flex flex-wrap gap-1">
          {cardFacts(post).map((fact, index) => (
            <span key={`${index}-${fact}`} className="rounded-lg bg-[#F1F4F8] px-2 py-[3px] text-[11px] text-[#374151]">
              {fact}
            </span>
          ))}
        </div>
        {footer && <div className={cn("mt-auto flex items-center gap-2 border-t border-[#F1F4F8] pt-2.5")}>{footer}</div>}
      </div>
    </article>
  );
}
