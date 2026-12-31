import { Plus, Settings } from "lucide-react";
import { Link, useLocation } from "wouter";
import { FOCUS } from "@/components/shared/post-board/classes";
import { todayText } from "@/components/shared/post-board/format";
import { HeroTabs, PostBoardHero } from "@/components/shared/post-board/hero";
import { cn } from "@/lib/utils";

export type SocialView = "grid" | "calendar";

export interface SocialPageHeaderProps {
  view: SocialView;
  /** e.g. "24 posts · 12 scheduled · 4 drafts · 3 posted". */
  countsLine: string;
  onCreate: () => void;
}

const VIEW_PATHS: Record<SocialView, string> = {
  grid: "/social-posts",
  calendar: "/social-posts/calendar",
};

/** The hero of the Grid and Calendar views: title, counts, view switch, settings link and the primary Create button. */
export function SocialPageHeader({ view, countsLine, onCreate }: SocialPageHeaderProps) {
  const [, setLocation] = useLocation();

  return (
    <PostBoardHero eyebrow={`Social · ${todayText()}`} title="Social posts" sub={countsLine} titleTestId="text-social-title" subTestId="text-social-counts">
      <div className="flex flex-wrap items-center gap-2.5">
        <HeroTabs
          label="Switch view"
          tabs={[
            { key: "grid", label: "Grid", testId: "toggle-view-grid" },
            { key: "calendar", label: "Calendar", testId: "toggle-view-calendar" },
          ]}
          value={view}
          onPick={(next) => {
            if (next !== view) setLocation(VIEW_PATHS[next]);
          }}
        />

        <Link
          href="/social-posts/settings"
          aria-label="Accounts and defaults"
          className={cn("grid h-12 w-12 flex-none place-items-center rounded-[14px] bg-white/10 text-white hover:bg-white/20", FOCUS)}
          data-testid="link-social-settings"
        >
          <Settings className="h-[18px] w-[18px]" />
        </Link>

        <button
          type="button"
          onClick={onCreate}
          className={cn("inline-flex h-11 cursor-pointer items-center gap-2 rounded-xl border-0 bg-[#F59E0B] px-[18px] font-bold text-[#1F2D44]", FOCUS)}
          data-testid="button-create-social-post"
        >
          <Plus className="h-4 w-4" />
          Create Social Post
        </button>
      </div>
    </PostBoardHero>
  );
}
