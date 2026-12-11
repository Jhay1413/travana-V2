/**
 * Class strings for the Messages page, copied from the design: exact hex colours, radii, heights and weights.
 * Navy #1F2D44, amber #F59E0B, card border #E3E8EF, input border #CBD5E1, muted text #4B5563.
 */

/** Keyboard focus ring (the design's 3px amber outline, 2px off). */
export const FOCUS =
  "focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-[#F59E0B] focus-visible:ring-offset-2";

/** White card with a 20px radius. Add padding with CARD_PAD_LIST (20px) or CARD_PAD_EDITOR (22px). */
export const CARD = "min-w-0 rounded-[20px] border border-[#E3E8EF] bg-white";
export const CARD_PAD_LIST = "p-5";
export const CARD_PAD_EDITOR = "p-[22px]";

export const H2 = "m-0 text-[17px] font-semibold";
export const SUBTITLE = "m-0 mt-0.5 text-[14px] text-[#4B5563]";
export const FIELD_LABEL = "flex flex-col gap-1.5 text-[13px] font-semibold";
export const FIELD_TITLE = "mb-2 text-[13px] font-semibold";
export const HELP = "text-[12px] font-normal text-[#4B5563]";
export const MONO = "font-mono";

export const INPUT = `box-border h-[44px] rounded-[12px] border border-[#CBD5E1] bg-white px-3 text-[14px] font-normal ${FOCUS}`;
export const TEXTAREA = `box-border rounded-[12px] border border-[#CBD5E1] bg-white px-3 py-2.5 text-[14px] font-normal leading-normal resize-y ${FOCUS}`;

/** Buttons. */
const BTN = `cursor-pointer disabled:cursor-not-allowed disabled:opacity-60 ${FOCUS}`;
export const BTN_PRIMARY = `h-[48px] rounded-[12px] border-0 bg-[#F59E0B] px-5 font-bold text-[#1F2D44] ${BTN}`;
export const BTN_PRIMARY_SMALL = `min-h-[40px] rounded-[10px] border-0 bg-[#F59E0B] px-3.5 font-bold text-[#1F2D44] ${BTN}`;
export const BTN_SECONDARY = `h-[48px] rounded-[12px] border border-[#CBD5E1] bg-white px-4 font-semibold ${BTN}`;
export const BTN_SECONDARY_SMALL = `h-[44px] rounded-[12px] border border-[#CBD5E1] bg-white px-3.5 font-semibold ${BTN}`;
export const BTN_ROW = `min-h-[40px] rounded-[10px] border border-[#CBD5E1] bg-white px-2.5 text-[13px] font-semibold ${BTN}`;
export const BTN_DARK = `inline-flex h-[48px] items-center justify-center rounded-[12px] border-0 bg-[#1F2D44] px-5 font-bold text-white no-underline ${BTN}`;
export const BTN_DANGER = `h-[44px] rounded-[12px] border-0 bg-[#B91C1C] px-3.5 font-semibold text-white ${BTN}`;
export const BTN_DANGER_OUTLINE = `h-[48px] rounded-[12px] border border-[#CBD5E1] bg-white px-4 font-semibold text-[#B91C1C] ${BTN}`;
export const LINK_BUTTON = `cursor-pointer border-0 bg-transparent p-0 text-[13px] font-semibold text-[#B45309] underline ${FOCUS}`;

/** Inline messages. */
export const ERROR_TEXT = "text-[13px] font-semibold text-[#B91C1C]";
export const NOTE_BOX = "rounded-[12px] border border-[#E3E8EF] bg-[#F8FAFC] px-3.5 py-3 text-[13px] leading-normal";
export const WARN_BOX = "rounded-[12px] border border-[#FDE68A] bg-[#FFFBEB] px-3.5 py-2.5 text-[13px]";
export const ERROR_BOX = "rounded-[12px] border border-[#FECACA] bg-[#FEF2F2] px-3.5 py-3 text-[13px]";

/** Settings row with a switch (quote tab). */
export const SETTING_ROW = "flex items-center justify-between gap-3 border-t border-[#F1F4F8] py-2.5";

/** Visually hidden but read by screen readers. */
export const SR_ONLY = "sr-only";

/** Page frame inside the app shell (same bleed as the other redesigned pages). */
export const PAGE_FRAME = "text-compact -m-4 flex min-h-full min-w-0 flex-col gap-[22px] bg-social-page p-4 text-[14px] text-[#1F2937] md:-m-6 md:p-6";

/** Pill used for statuses. Colours come from lib/pill-status.ts via inline style. */
export const PILL = "inline-block whitespace-nowrap rounded-full px-[9px] py-[3px] text-[11px] font-semibold";

/** Segmented control (Category, Send on, Who can use it). */
export const SEGMENTED = "flex w-fit flex-wrap gap-1 rounded-[12px] bg-[#F1F4F8] p-1";
export const SEGMENT_BASE = `min-h-[40px] cursor-pointer rounded-[10px] border-0 px-3.5 text-[13px] font-semibold ${FOCUS}`;
export const SEGMENT_ON = "bg-white text-[#1F2D44] shadow-[0_1px_3px_rgba(15,27,46,.15)]";
export const SEGMENT_OFF = "bg-transparent text-[#4B5563]";

/** Round toggle chip (channels, template chooser). */
export const CHIP_BASE = `min-h-[40px] rounded-full border px-3.5 text-[13px] font-semibold ${FOCUS}`;
export const CHIP_ON = "border-[#1F2D44] bg-[#1F2D44] text-white";
export const CHIP_OFF = "border-[#CBD5E1] bg-white text-[#1F2937]";

/** Dashed "+ First name" detail chip. */
export const DETAIL_CHIP = `min-h-[36px] cursor-pointer rounded-full border border-dashed border-[#CBD5E1] bg-white px-3 text-[12px] font-semibold ${FOCUS}`;

/** Switch track and knob. */
export const SWITCH_TRACK = `flex h-7 w-12 flex-none rounded-full border-0 p-[3px] ${FOCUS}`;
export const SWITCH_KNOB = "block h-[22px] w-[22px] rounded-full bg-white shadow-[0_1px_2px_rgba(0,0,0,.2)]";

/** List button (template / update lists). */
export const LIST_BUTTON_BASE = `box-border flex w-full cursor-pointer flex-col gap-1 rounded-[14px] text-left text-[#1F2937] ${FOCUS}`;
export const LIST_BUTTON_ON = "border-2 border-[#F59E0B] bg-[#FFFBEB] px-[13px] py-[11px]";
export const LIST_BUTTON_OFF = "border border-[#E3E8EF] bg-white px-3.5 py-3";

/** Phone preview. */
export const PHONE_WHATSAPP = "min-h-[300px] rounded-[28px] border-8 border-[#1F2D44] bg-[#E7DED3] px-3.5 pb-[22px] pt-[18px]";
export const PHONE_PLAIN = "min-h-[300px] rounded-[28px] border-8 border-[#1F2D44] bg-[#EEF1F5] px-3.5 pb-[22px] pt-[18px]";
export const BUBBLE = "max-w-[92%] rounded-tl-[4px] rounded-tr-[14px] rounded-br-[14px] rounded-bl-[14px] bg-white px-3 py-2.5 text-[13px] leading-normal shadow-[0_1px_1px_rgba(0,0,0,.12)]";
