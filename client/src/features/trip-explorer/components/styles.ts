import { cn } from "@/lib/utils";

/** The design's amber focus ring on every control. */
export const FOCUS = "focus-visible:outline focus-visible:outline-[3px] focus-visible:outline-offset-2 focus-visible:outline-[#F59E0B]";

export function chipClass(on: boolean): string {
  return cn(
    "min-h-8 cursor-pointer rounded-full border px-2.5 text-xs font-semibold",
    on ? "border-[#111827] bg-[#111827] text-white" : "border-[#CBD5E1] bg-white text-[#374151]",
    FOCUS,
  );
}

export function segmentClass(on: boolean): string {
  return cn(
    "min-h-9 cursor-pointer rounded-[10px] border-0 px-3 text-[13px] font-semibold",
    on ? "bg-white text-[#111827] shadow-[0_1px_3px_rgba(15,27,46,.15)]" : "bg-transparent text-[#4B5563]",
    FOCUS,
  );
}

/** White button with a grey border (Export CSV, Previous / Next). */
export const OUTLINE_BUTTON = cn("cursor-pointer border border-[#CBD5E1] bg-white font-semibold text-[#111827] disabled:cursor-default disabled:opacity-50", FOCUS);

/** The amber call to action (Save this view, Open client). */
export const AMBER_BUTTON = cn("cursor-pointer border-0 bg-[#F59E0B] font-bold text-[#111827] disabled:cursor-default disabled:opacity-60", FOCUS);

export const CARD = "rounded-[18px] border border-[#E3E8EF] bg-white";
