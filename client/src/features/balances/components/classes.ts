/**
 * Class strings for the Balances page, copied from the design: exact hex colours, radii, heights and weights.
 * Navy #1F2D44, amber #F59E0B, card border #E3E8EF, input border #CBD5E1, muted text #4B5563.
 */

/** Keyboard focus ring (3px amber outline, 2px off). */
export const FOCUS = "focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-[#F59E0B] focus-visible:ring-offset-2";

export const PAGE_FRAME =
  "text-compact -m-4 flex min-h-full min-w-0 flex-col gap-5 bg-social-page p-4 text-[14px] text-[#1F2937] md:-m-6 md:p-6";

/** The 12px-text chip used for filters, agents, quick dates and payment methods. */
export function chipClass(on: boolean): string {
  return `min-h-[36px] cursor-pointer rounded-full border px-3 text-[12px] font-semibold ${FOCUS} ${
    on ? "border-[#1F2D44] bg-[#1F2D44] text-white" : "border-[#CBD5E1] bg-white text-[#374151]"
  }`;
}

export const INPUT = `box-border h-[42px] rounded-[10px] border border-[#CBD5E1] bg-white px-3 text-[14px] ${FOCUS}`;
export const FIELD_LABEL = "flex flex-col gap-[5px] text-[12px] font-semibold";
export const ERROR_LINE = "text-[12px] font-semibold text-[#B91C1C]";

export const BTN_AMBER = `h-[44px] cursor-pointer rounded-[12px] border-0 bg-[#F59E0B] px-[18px] font-bold text-[#1F2D44] disabled:cursor-not-allowed disabled:opacity-60 ${FOCUS}`;
export const BTN_PURPLE = `h-[44px] cursor-pointer self-start rounded-[12px] border-0 bg-[#6D28D9] px-[18px] font-bold text-white disabled:cursor-not-allowed disabled:opacity-60 ${FOCUS}`;
export const BTN_OUTLINE = `h-[44px] cursor-pointer rounded-[12px] border border-[#CBD5E1] bg-white px-3.5 font-semibold disabled:cursor-not-allowed disabled:opacity-60 ${FOCUS}`;
export const BTN_DANGER = `h-[44px] cursor-pointer rounded-[12px] border-0 bg-[#B91C1C] px-3.5 font-semibold text-white disabled:cursor-not-allowed disabled:opacity-60 ${FOCUS}`;
/** Small text button on a payment row (Edit / Delete). */
export const BTN_TEXT = `min-h-[32px] cursor-pointer rounded-[8px] border-0 bg-transparent px-2 text-[12px] font-semibold text-[#4B5563] hover:text-[#1F2937] ${FOCUS}`;

/** Row grid of the list (design: client, agent, departs, balance due, still to pay, status, chase). */
export const ROW_GRID = "minmax(0, 1.6fr) 80px 130px 140px 150px 120px minmax(270px, 1.5fr)";
