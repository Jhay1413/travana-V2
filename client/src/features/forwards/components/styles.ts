/** White rounded card used by the page's light sections. */
export const CARD = "min-w-0 rounded-[20px] border border-social-border bg-card p-4 xl:p-[22px]";
export const TH = "px-2 py-2 text-[12px] font-medium text-social-muted";
export const TD = "border-t border-social-border px-2 py-3";
export const LINK = "text-[13px] font-semibold text-social-orange-text hover:underline xl:text-[14px]";
/** Gold focus ring from the reference. */
export const FOCUS = "focus-visible:outline-[3px] focus-visible:outline-offset-2 focus-visible:outline-[#FBBF24]";
/** Same figure style as the reference's gradient numbers. */
export const GOLD_TEXT_STYLE = {
  background: "linear-gradient(90deg, #FDE68A, #F59E0B)",
  WebkitBackgroundClip: "text",
  backgroundClip: "text",
  color: "transparent",
} as const;
