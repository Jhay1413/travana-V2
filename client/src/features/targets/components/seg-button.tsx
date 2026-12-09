import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

export const FOCUS = "focus-visible:outline-[3px] focus-visible:outline-offset-2 focus-visible:outline-[#F59E0B]";
export const CARD = "rounded-[20px] border border-[#E3E8EF] bg-white p-[22px]";
export const GROUP = "flex gap-1 rounded-xl bg-[#F1F4F8] p-1";

/** One button of a segmented control; `dark` is the style used on the hero's dark background. */
export function SegButton({
  on,
  dark = false,
  onClick,
  testId,
  children,
}: {
  on: boolean;
  dark?: boolean;
  onClick: () => void;
  testId: string;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      aria-pressed={on}
      onClick={onClick}
      data-testid={testId}
      className={cn(
        "min-h-[40px] cursor-pointer rounded-[10px] border-0 px-[14px] text-[13px] font-semibold",
        FOCUS,
        dark
          ? on
            ? "bg-[#F59E0B] text-[#1F2D44]"
            : "bg-transparent text-white"
          : on
            ? "bg-white text-[#1F2D44] shadow-[0_1px_3px_rgba(15,27,46,.15)]"
            : "bg-transparent text-[#4B5563]",
      )}
    >
      {children}
    </button>
  );
}
