/**
 * Class strings for the redesigned Integrations page, copied from the design: exact hex colours, radii, heights and weights.
 * Navy #1F2D44, amber #F59E0B, card border #E3E8EF, input border #CBD5E1, muted text #4B5563.
 */

/** Keyboard focus ring (the design's 3px amber outline, 2px off). */
export const FOCUS = "focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-[#F59E0B] focus-visible:ring-offset-2";

/** White card, 20px radius. */
export const PAGE_CARD = "min-w-0 rounded-[20px] border border-[#E3E8EF] bg-white";

const BTN = `cursor-pointer disabled:cursor-not-allowed disabled:opacity-60 ${FOCUS}`;
/** Navy button (card "Connect", Reconnect, Send a test). */
export const BTN_NAVY_SMALL = `min-h-[40px] rounded-[10px] border-0 bg-[#1F2D44] px-4 text-[13px] font-semibold text-white ${BTN}`;
export const BTN_NAVY = `h-[44px] rounded-[12px] border-0 bg-[#1F2D44] px-[18px] font-semibold text-white ${BTN}`;
export const BTN_NAVY_LARGE = `h-[48px] rounded-[12px] border-0 bg-[#1F2D44] px-5 font-semibold text-white ${BTN}`;
/** Amber "Connect". */
export const BTN_AMBER = `h-[48px] rounded-[12px] border-0 bg-[#F59E0B] px-[22px] font-bold text-[#1F2D44] ${BTN}`;
export const BTN_OUTLINE_SMALL = `min-h-[40px] rounded-[10px] border border-[#CBD5E1] bg-white px-4 text-[13px] font-semibold text-[#1F2937] ${BTN}`;
export const BTN_OUTLINE_LARGE = `h-[48px] rounded-[12px] border border-[#CBD5E1] bg-white px-4 font-semibold text-[#1F2937] ${BTN}`;
export const BTN_OUTLINE_MEDIUM = `h-[44px] rounded-[12px] border border-[#CBD5E1] bg-white px-3.5 font-semibold ${BTN}`;
export const BTN_DANGER = `h-[44px] rounded-[12px] border-0 bg-[#B91C1C] px-3.5 font-semibold text-white ${BTN}`;
export const BTN_DANGER_OUTLINE = `min-h-[40px] rounded-[10px] border border-[#CBD5E1] bg-white px-3.5 text-[13px] font-semibold text-[#B91C1C] ${BTN}`;
export const LINK_AMBER = `cursor-pointer border-0 bg-transparent p-0 text-[13px] font-semibold text-[#B45309] underline hover:text-[#92400E] ${FOCUS}`;

export const H2 = "m-0 text-[18px] font-semibold";
export const MUTED = "text-[#4B5563]";
