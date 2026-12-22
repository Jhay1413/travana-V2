import type { ReactNode } from "react";
import { cn } from "@/lib/utils";
import { LEVEL_NAMES } from "../lib/travel-data";
import type { TravelPlaceLevel } from "../types";

const LEVEL_PILL: Record<TravelPlaceLevel, string> = {
  country: "bg-[#DBEAFE] text-[#1D4ED8]",
  destination: "bg-[#EDE9FE] text-[#6D28D9]",
  resort: "bg-[#D1FAE5] text-[#047857]",
  hotel: "bg-[#FEF3C7] text-[#92400E]",
};

export function LevelPill({ level, testId }: { level: TravelPlaceLevel; testId?: string }) {
  return (
    <span className={cn("whitespace-nowrap rounded-full px-2.5 py-[3px] text-[11px] font-semibold", LEVEL_PILL[level])} data-testid={testId}>
      {LEVEL_NAMES[level].one}
    </span>
  );
}

interface SwitchProps {
  checked: boolean;
  label: string;
  onChange: () => void;
  disabled?: boolean;
  testId?: string;
}

/** The design's 48 x 28 amber switch. */
export function TravelSwitch({ checked, label, onChange, disabled, testId }: SwitchProps) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={onChange}
      data-testid={testId}
      className={cn(
        "flex h-7 w-12 flex-none cursor-pointer rounded-full border-0 p-[3px] disabled:cursor-not-allowed disabled:opacity-60",
        checked ? "justify-end bg-[#F59E0B]" : "justify-start bg-[#CBD5E1]",
      )}
    >
      <span className="block h-[22px] w-[22px] rounded-full bg-white shadow-[0_1px_2px_rgba(0,0,0,.2)]" />
    </button>
  );
}

interface ChipProps {
  on: boolean;
  onClick: () => void;
  children: ReactNode;
  disabled?: boolean;
  testId?: string;
}

/** A pill toggle: dark when on. Used for stars, boards, rooms and the hotel filters. */
export function Chip({ on, onClick, children, disabled, testId }: ChipProps) {
  return (
    <button
      type="button"
      aria-pressed={on}
      disabled={disabled}
      onClick={onClick}
      data-testid={testId}
      className={cn(
        "min-h-9 cursor-pointer rounded-full border px-3 text-xs font-semibold disabled:cursor-default",
        on ? "border-[#1F2D44] bg-[#1F2D44] text-white" : "border-[#CBD5E1] bg-white text-[#374151]",
      )}
    >
      {children}
    </button>
  );
}

export function StatusPill({ tone, children, testId }: { tone: "hidden" | "needs" | "complete"; children: ReactNode; testId?: string }) {
  const tones = { hidden: "bg-[#F1F4F8] text-[#4B5563]", needs: "bg-[#FEF3C7] text-[#92400E]", complete: "bg-[#D1FAE5] text-[#047857]" };
  return (
    <span className={cn("rounded-full px-2.5 py-[3px] text-[11px] font-semibold", tones[tone])} data-testid={testId}>
      {children}
    </span>
  );
}

export const INPUT_CLASS =
  "box-border h-[42px] rounded-[10px] border border-[#CBD5E1] bg-white px-3 text-sm font-normal text-[#1F2937] disabled:bg-[#F8FAFC] read-only:bg-[#F8FAFC]";

export const CARD_CLASS = "rounded-[18px] border border-[#E3E8EF] bg-white";
