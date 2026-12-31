import { postArtStyle } from "@/components/shared/post-board/art";
import { CardArt, CardFooter, CardShell, PosterRow } from "@/components/shared/post-board/card";
import { postedAgo } from "@/components/shared/post-board/format";
import type { GeneralPostItem } from "@/features/social/api/social-post.api";
import { useSocialChannel } from "@/features/social/api/use-social-settings-queries";
import { canDeleteGeneralPost, communitySourceWarningText, GENERAL_POST_LABEL, generalPostCover, generalPostName, generalPostStatus } from "@/features/social/lib/general-post";
import { cardColours } from "./board-view";
import { ART_CHIP, ArtPhoto, SourceWarning, StatusBadge } from "./card-art-parts";
import { postPlatforms } from "./card-fields";
import { PostCardMenu } from "./post-card-menu";
import { PostCardStatusBar } from "./post-card-status-bar";
import { PrimaryCardButton } from "./primary-card-button";

export interface GeneralPostCardProps {
  post: GeneralPostItem;
  busy: boolean;
  onEdit: (post: GeneralPostItem) => void;
  onMoveToDrafts: (post: GeneralPostItem) => void;
  onDelete: (post: GeneralPostItem) => void;
}

/** Card of a social post that has no quote: same shell as a quote card, with no deal fields, portal or featured toggles. */
export function GeneralPostCard({ post, busy, onEdit, onMoveToDrafts, onDelete }: GeneralPostCardProps) {
  const status = generalPostStatus(post);
  const penLabel = status === "posted" ? "Post again" : "Edit post";
  const { data: channel } = useSocialChannel();
  const cover = generalPostCover(post);
  const name = generalPostName(post);
  const posterLine = [post.branch_name, post.created_at ? postedAgo(post.created_at) : ""].filter(Boolean).join(" · ");
  const sourceWarning = communitySourceWarningText(post.communitySourceWarning);

  return (
    <CardShell testId={`card-general-post-${post.id}`}>
      <CardArt style={postArtStyle(null, cardColours(null))}>
        {cover ? (
          <ArtPhoto src={cover} alt={name} testId={`img-general-post-${post.id}`} />
        ) : (
          <span aria-hidden="true" className="absolute inset-0" data-testid={`placeholder-general-post-${post.id}`} />
        )}
        <div className="relative flex items-start justify-between gap-1.5">
          <span className={ART_CHIP} data-testid={`badge-general-post-${post.id}`}>{GENERAL_POST_LABEL}</span>
          <StatusBadge status={status} />
        </div>
      </CardArt>

      <div className="flex flex-1 flex-col gap-2 px-3.5 pb-3.5 pt-3">
        {post.creator_name ? (
          <PosterRow name={post.creator_name} line={posterLine} testId={`text-poster-${post.id}`} />
        ) : (
          posterLine && <p className="m-0 text-[12px] text-[#4B5563]">{posterLine}</p>
        )}
        <h3 className="m-0 text-[15px] font-semibold leading-[1.3]" data-testid={`text-title-${post.id}`}>{name}</h3>
        {sourceWarning && <SourceWarning text={sourceWarning} testId={`warning-community-source-${post.id}`} />}

        <div className="mt-auto flex flex-col gap-2">
          <PostCardStatusBar
            status={status}
            postSchedule={post.postSchedule}
            onSchedule={() => onEdit(post)}
            platforms={postPlatforms({ onlySocialsTargets: post.only_socials_targets }, channel)}
            onOpen={() => onEdit(post)}
          />
          <CardFooter>
            <PrimaryCardButton label={penLabel} onClick={() => onEdit(post)} testId={`button-edit-post-${post.id}`} />
            <PostCardMenu
              quoteId={post.id}
              status={status}
              postSchedule={post.postSchedule}
              busy={busy}
              canDelete={canDeleteGeneralPost(post)}
              onEdit={() => onEdit(post)}
              onSchedule={() => onEdit(post)}
              onMoveToDrafts={() => onMoveToDrafts(post)}
              onDelete={() => onDelete(post)}
            />
          </CardFooter>
        </div>
      </div>
    </CardShell>
  );
}
