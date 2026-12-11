import type { KeyboardEvent } from "react";
import { cn } from "@/lib/utils";
import { FOCUS } from "./classes";

export interface TabItem<T extends string> {
  id: T;
  label: string;
  /** Small number or text after the label ("6", "4 on"). Hidden when empty. */
  count?: string | number | null;
}

interface TabListProps<T extends string> {
  tabs: readonly TabItem<T>[];
  active: T;
  onSelect: (id: T) => void;
  ariaLabel: string;
}

/** The white tray of four tabs. Arrow keys move between tabs. */
export function TabList<T extends string>({ tabs, active, onSelect, ariaLabel }: TabListProps<T>) {
  const onKeyDown = (event: KeyboardEvent<HTMLButtonElement>, index: number) => {
    const step = event.key === "ArrowRight" ? 1 : event.key === "ArrowLeft" ? -1 : 0;
    if (step === 0) return;
    event.preventDefault();
    const next = tabs[(index + step + tabs.length) % tabs.length];
    if (next) {
      onSelect(next.id);
      document.getElementById(`mc-tab-${next.id}`)?.focus();
    }
  };
  return (
    <div
      role="tablist"
      aria-label={ariaLabel}
      className="flex w-fit max-w-full flex-wrap gap-1.5 rounded-[16px] border border-[#E3E8EF] bg-white p-1.5"
    >
      {tabs.map((tab, index) => {
        const on = tab.id === active;
        const hasCount = tab.count !== undefined && tab.count !== null && tab.count !== "";
        return (
          <button
            key={tab.id}
            id={`mc-tab-${tab.id}`}
            type="button"
            role="tab"
            aria-selected={on}
            aria-controls={`mc-panel-${tab.id}`}
            tabIndex={on ? 0 : -1}
            onClick={() => onSelect(tab.id)}
            onKeyDown={(e) => onKeyDown(e, index)}
            className={cn(
              "inline-flex min-h-[44px] cursor-pointer items-center gap-2 rounded-[12px] border-0 px-4 text-[14px] font-semibold",
              FOCUS,
              on ? "bg-[#1F2D44] text-white" : "bg-transparent text-[#374151]",
            )}
          >
            {tab.label}
            {hasCount ? (
              <span className={cn("rounded-full px-2 py-px text-[12px]", on ? "bg-white/[.18]" : "bg-[#F1F4F8]")}>{tab.count}</span>
            ) : null}
          </button>
        );
      })}
    </div>
  );
}
