import type { ReactNode } from "react";
import { cn } from "@/lib/utils";
import { FOCUS } from "./classes";

export interface PostBoardHeroProps {
  /** The small line above the title, e.g. "Community · Wed 16 Dec 2026". */
  eyebrow: string;
  title: string;
  sub: string;
  titleTestId: string;
  subTestId: string;
  /** The controls on the right. */
  children: ReactNode;
}

/** The navy panel at the top of a post board. */
export function PostBoardHero({ eyebrow, title, sub, titleTestId, subTestId, children }: PostBoardHeroProps) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-[18px] rounded-[20px] bg-[linear-gradient(120deg,#0F1B2E,#2D4262)] px-[26px] py-[22px] text-white">
      <div>
        <div className="text-[13px] text-[#CBD5E1]">{eyebrow}</div>
        <h1 className="m-0 mt-1 text-[28px] font-semibold" data-testid={titleTestId}>{title}</h1>
        <p className="m-0 mt-1 min-h-[21px] text-[#E2E8F0]" data-testid={subTestId}>{sub}</p>
      </div>
      {children}
    </div>
  );
}

export interface HeroTab<K extends string> {
  key: K;
  label: string;
  /** Shown in a small badge when given. */
  count?: number;
  testId: string;
}

export interface HeroTabsProps<K extends string> {
  label: string;
  tabs: HeroTab<K>[];
  value: K;
  onPick: (key: K) => void;
}

/** The translucent pill group on the hero; the active one is orange. */
export function HeroTabs<K extends string>({ label, tabs, value, onPick }: HeroTabsProps<K>) {
  return (
    <div role="tablist" aria-label={label} className="flex gap-1 rounded-[14px] bg-white/10 p-1">
      {tabs.map((t) => {
        const on = value === t.key;
        return (
          <button
            key={t.key}
            type="button"
            role="tab"
            aria-selected={on}
            onClick={() => onPick(t.key)}
            className={cn(
              "inline-flex min-h-10 cursor-pointer items-center gap-2 rounded-[10px] border-0 px-3.5 text-[13px] font-semibold",
              FOCUS,
              on ? "bg-[#F59E0B] text-[#1F2D44]" : "bg-transparent text-white",
            )}
            data-testid={t.testId}
          >
            {t.label}
            {t.count !== undefined && (
              <span className={cn("rounded-full px-[7px] py-px text-[11px]", on ? "bg-[rgba(31,45,68,.15)]" : "bg-white/15")}>{t.count}</span>
            )}
          </button>
        );
      })}
    </div>
  );
}
