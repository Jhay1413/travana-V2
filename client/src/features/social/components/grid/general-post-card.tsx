import { AlertTriangle, CheckCircle2, Clock, ImageIcon, Pencil, type LucideIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { GeneralPostItem } from "@/features/social/api/social-post.api";
import { useSocialChannel } from "@/features/social/api/use-social-settings-queries";
import { canDeleteGeneralPost, communitySourceWarningText, GENERAL_POST_LABEL, generalPostCover, generalPostName, generalPostStatus } from "@/features/social/lib/general-post";
import { STATUS_META, type SocialPostStatus } from "@/features/social/lib/post-status";
import { cn } from "@/lib/utils";
import { postPlatforms } from "./card-fields";
import { PostCardMenu } from "./post-card-menu";
import { PostCardStatusBar } from "./post-card-status-bar";

const STATUS_ICONS: Partial<Record<SocialPostStatus, LucideIcon>> = {
  scheduled: Clock,
  posted: CheckCircle2,
  draft: Pencil,
};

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
  const StatusIcon = STATUS_ICONS[status] ?? Pencil;
  const penLabel = status === "posted" ? "Post again" : "Edit post";
  const { data: channel } = useSocialChannel();
  const cover = generalPostCover(post);
  const name = generalPostName(post);
  const byline = [post.creator_name, post.branch_name].filter(Boolean).join(" · ");
  const sourceWarning = communitySourceWarningText(post.communitySourceWarning);

  return (
    <article className="flex flex-col overflow-hidden rounded-2xl border border-social-border bg-card text-card-foreground shadow-[0_1px_2px_rgba(30,41,59,.05)]" data-testid={`card-general-post-${post.id}`}>
      <div className="relative h-[174px] overflow-hidden bg-social-page">
        {cover ? (
          <img src={cover} alt={name} className="h-full w-full object-cover" data-testid={`img-general-post-${post.id}`} />
        ) : (
          <div className="flex h-full w-full items-center justify-center text-social-muted" data-testid={`placeholder-general-post-${post.id}`}>
            <ImageIcon className="h-8 w-8" aria-hidden="true" />
          </div>
        )}
        <span className="absolute left-3 top-3 inline-flex items-center gap-[5px] whitespace-nowrap rounded-full bg-white/95 px-2.5 py-[3px] text-[11.5px] font-semibold text-[#1F2937]" data-testid={`badge-general-post-${post.id}`}>
          {GENERAL_POST_LABEL}
        </span>
        <span className={cn("absolute right-3 top-3 inline-flex items-center gap-[5px] whitespace-nowrap rounded-full px-2.5 py-[3px] text-[11.5px] font-semibold shadow-[0_1px_3px_rgba(0,0,0,.18)]", STATUS_META[status].badgeClass)}>
          <StatusIcon className="h-3 w-3" />
          {STATUS_META[status].label}
        </span>
      </div>

      <div className="flex flex-1 flex-col gap-[11px] px-4 py-3.5">
        <div className="min-w-0">
          <h3 className="truncate text-[15px] font-semibold" data-testid={`text-title-${post.id}`}>{name}</h3>
          {byline && <p className="mt-0.5 truncate text-[12.5px] text-social-muted">{byline}</p>}
          {sourceWarning && (
            <p className="mt-1 flex items-center gap-1.5 text-[12px] font-medium text-amber-700" data-testid={`warning-community-source-${post.id}`}>
              <AlertTriangle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span className="truncate">{sourceWarning}</span>
            </p>
          )}
        </div>

        <div className="mt-auto flex flex-col gap-[11px]">
          <PostCardStatusBar
            status={status}
            postSchedule={post.postSchedule}
            isGenerating={false}
            onSchedule={() => onEdit(post)}
            onGenerate={() => onEdit(post)}
            platforms={postPlatforms({ onlySocialsTargets: post.only_socials_targets }, channel)}
            onOpen={() => onEdit(post)}
          />
          <div className="flex items-center gap-2">
            <Button
              type="button"
              variant="outline"
              className="inline-flex h-[38px] flex-1 items-center justify-center gap-2 rounded-[10px] border-social-border bg-card text-[13px] font-semibold"
              onClick={() => onEdit(post)}
              data-testid={`button-edit-post-${post.id}`}
            >
              <Pencil className="h-4 w-4" />
              {penLabel}
            </Button>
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
          </div>
        </div>
      </div>
    </article>
  );
}
