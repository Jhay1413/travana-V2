import { AlertTriangle, CheckCircle2, Clock, Pencil, Sparkles, type LucideIcon } from "lucide-react";
import { PHOTO_SHADE } from "@/components/shared/post-board/art";
import { STATUS_META, type SocialPostStatus } from "@/features/social/lib/post-status";
import { cn } from "@/lib/utils";

const STATUS_ICONS: Record<SocialPostStatus, LucideIcon> = {
  scheduled: Clock,
  posted: CheckCircle2,
  draft: Pencil,
  not_generated: Sparkles,
};

export const ART_CHIP = "min-w-0 truncate rounded-full bg-white/[.92] px-2.5 py-[3px] text-[11px] font-semibold text-[#1F2937]";

/** The photo behind a card's art, under the dark shade (a real <img>, so it has a name and a src). */
export function ArtPhoto({ src, alt, testId }: { src: string; alt: string; testId?: string }) {
  return (
    <>
      <img src={src} alt={alt} className="absolute inset-0 h-full w-full object-cover" data-testid={testId} />
      <span aria-hidden="true" className="absolute inset-0" style={{ background: PHOTO_SHADE }} />
    </>
  );
}

export function StatusBadge({ status }: { status: SocialPostStatus }) {
  const Icon = STATUS_ICONS[status];
  return (
    <span className={cn("inline-flex flex-none items-center gap-[5px] whitespace-nowrap rounded-full px-2.5 py-[3px] text-[11px] font-semibold", STATUS_META[status].badgeClass)}>
      <Icon className="h-3 w-3" />
      {STATUS_META[status].label}
    </span>
  );
}

export function SourceWarning({ text, testId }: { text: string; testId: string }) {
  return (
    <p className="m-0 flex items-center gap-1.5 text-[12px] font-medium text-amber-700" data-testid={testId}>
      <AlertTriangle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
      <span className="truncate">{text}</span>
    </p>
  );
}
