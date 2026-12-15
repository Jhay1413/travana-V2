import { cn } from "@/lib/utils";

/** The amber focus ring used on every Trip Explorer control, so the audit log looks like the same app. */
export const FOCUS = "focus-visible:outline focus-visible:outline-[3px] focus-visible:outline-offset-2 focus-visible:outline-[#F59E0B]";

export const CARD = "rounded-[18px] border border-[#E3E8EF] bg-white";

export function chipClass(on: boolean): string {
  return cn(
    "min-h-8 cursor-pointer rounded-full border px-2.5 text-xs font-semibold",
    on ? "border-[#111827] bg-[#111827] text-white" : "border-[#CBD5E1] bg-white text-[#374151]",
    FOCUS,
  );
}

export const OUTLINE_BUTTON = cn("cursor-pointer border border-[#CBD5E1] bg-white font-semibold text-[#111827] disabled:cursor-default disabled:opacity-50", FOCUS);

export const CONTROL = cn("h-11 rounded-xl border border-[#CBD5E1] bg-white px-3 text-[13px] text-[#111827]", FOCUS);
