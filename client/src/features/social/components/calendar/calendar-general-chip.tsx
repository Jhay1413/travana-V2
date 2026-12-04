import { CheckCircle2, Clock, Facebook, Instagram } from "lucide-react";
import { cn } from "@/lib/utils";
import type { GeneralPostItem } from "../../api/social-post.api";
import { useSocialChannel } from "../../api/use-social-settings-queries";
import { GENERAL_POST_LABEL, generalPostCover, generalPostName, generalPostStatus } from "../../lib/general-post";
import { postPlatforms } from "../grid/card-fields";
import { chipTime } from "./calendar-range";

interface CalendarGeneralChipProps {
  post: GeneralPostItem;
  large?: boolean;
  onOpen: (post: GeneralPostItem) => void;
}

/** A general post on the calendar: same look as a quote chip, labelled "General post", opens the editor on click (not draggable). */
export function CalendarGeneralChip({ post, large = false, onOpen }: CalendarGeneralChipProps) {
  const posted = generalPostStatus(post) === "posted";
  const image = generalPostCover(post);
  const size = large ? 30 : 22;
  const StatusIcon = posted ? CheckCircle2 : Clock;
  const time = post.postSchedule ? chipTime(post.postSchedule) : "";
  const name = generalPostName(post);
  const { data: channel } = useSocialChannel();
  const platforms = postPlatforms({ onlySocialsTargets: post.only_socials_targets }, channel);

  return (
    <button
      type="button"
      onClick={() => onOpen(post)}
      title={`${GENERAL_POST_LABEL}: ${name}`}
      data-testid={`calendar-general-chip-${post.id}`}
      className={cn(
        "flex w-full items-center gap-1.5 rounded-md border text-left transition-shadow hover:shadow-sm",
        large ? "p-1.5" : "p-1",
        posted ? "border-status-posted-fg/20 bg-status-posted-bg" : "border-status-scheduled-fg/20 bg-status-scheduled-bg",
      )}
    >
      {image ? (
        <img src={image} alt="" style={{ width: size, height: size }} className="shrink-0 rounded object-cover" draggable={false} />
      ) : (
        <span style={{ width: size, height: size }} className="shrink-0 rounded bg-slate-200" />
      )}
      <span className="min-w-0 flex-1">
        <span className={cn("block truncate font-medium text-social-navy", large ? "text-sm" : "text-xs")}>{name}</span>
        <span className={cn("flex items-center gap-1 text-[11px]", posted ? "text-status-posted-fg" : "text-status-scheduled-fg")}>
          <StatusIcon className="h-3 w-3" aria-hidden="true" />
          {time}
          <span className="truncate font-semibold">{GENERAL_POST_LABEL}</span>
          {platforms.length > 0 && (
            <span className="ml-auto flex items-center gap-0.5">
              {platforms.map((p) =>
                p === "instagram" ? (
                  <Instagram key={p} role="img" aria-label="Instagram" className="h-3 w-3 text-pink-600" />
                ) : (
                  <Facebook key={p} role="img" aria-label="Facebook" className="h-3 w-3 text-blue-600" />
                ),
              )}
            </span>
          )}
        </span>
      </span>
    </button>
  );
}
