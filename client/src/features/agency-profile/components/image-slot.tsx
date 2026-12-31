import type { ChangeEvent, CSSProperties } from "react";
import { ACCEPTED_IMAGE_TYPES, type ImageSlotSpec } from "../lib/profile-view";
import { FOCUS } from "./classes";

interface ImageSlotProps {
  spec: ImageSlotSpec;
  url: string;
  /** Behind the dark-background logo. */
  mainColour: string;
  uploading: boolean;
  disabled: boolean;
  fileNote: string;
  warnings: string[];
  onPick: (file: File) => void;
  onRemove: () => void;
}

const CHECKERBOARD = "repeating-conic-gradient(#F1F4F8 0% 25%, #fff 0% 50%) 50% / 16px 16px";

export function ImageSlot({ spec, url, mainColour, uploading, disabled, fileNote, warnings, onPick, onRemove }: ImageSlotProps) {
  const { slot, label, help, shape, needed } = spec;
  const dark = shape === "wide-dark";
  const square = shape === "square";
  const stage: CSSProperties = { height: square ? 110 : 90, background: dark ? mainColour : CHECKERBOARD };
  const pill = url ? "bg-[#D1FAE5] text-[#047857]" : needed ? "bg-[#FEF3C7] text-[#92400E]" : "bg-[#F1F4F8] text-[#4B5563]";
  const imageClass = square
    ? "h-[90px] w-[90px] rounded-[18px] object-contain"
    : shape === "banner"
      ? "h-full w-full object-cover"
      : "max-h-16 max-w-[85%] object-contain";

  const change = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    // Cleared so that picking the same file again still fires.
    event.target.value = "";
    if (file) onPick(file);
  };

  return (
    <div className="flex min-w-0 flex-col gap-2.5 rounded-2xl border border-[#E3E8EF] p-3.5" data-testid={`image-slot-${slot}`}>
      <div className="flex items-start justify-between gap-2">
        <div>
          <b className="font-semibold">{label}</b>
          <div className="text-[12px] text-[#4B5563]">{help}</div>
        </div>
        <span className={`whitespace-nowrap rounded-full px-2.5 py-[3px] text-[11px] font-semibold ${pill}`}>
          {url ? "Added" : needed ? "Needed" : "Optional"}
        </span>
      </div>
      <div className="grid place-items-center overflow-hidden rounded-xl border border-dashed border-[#CBD5E1]" style={stage}>
        {url ? (
          <img src={url} alt={label} className={imageClass} />
        ) : (
          <span className={`text-[12px] font-semibold ${dark ? "text-white/70" : "text-[#9CA3AF]"}`}>
            {square ? "Icon" : shape === "banner" ? "Image" : "Your logo"}
          </span>
        )}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <label
          className="relative inline-flex min-h-10 cursor-pointer items-center gap-1.5 rounded-[10px] border border-[#F59E0B] bg-[#FFFBEB] px-3.5 text-[13px] font-semibold text-[#B45309] focus-within:ring-[3px] focus-within:ring-[#F59E0B] focus-within:ring-offset-2"
          data-testid={`button-upload-${slot}`}
        >
          <svg aria-hidden width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
            <path d="M12 16V4M7 9l5-5 5 5M5 20h14" />
          </svg>
          {uploading ? "Uploading..." : url ? "Replace" : "Upload"}
          <input
            type="file"
            accept={ACCEPTED_IMAGE_TYPES}
            disabled={uploading || disabled}
            onChange={change}
            aria-label={`${url ? "Replace" : "Upload"} ${label.toLowerCase()}`}
            className="absolute inset-0 w-full cursor-pointer opacity-0"
          />
        </label>
        {url ? (
          <button
            type="button"
            onClick={onRemove}
            disabled={uploading || disabled}
            className={`min-h-10 cursor-pointer rounded-[10px] border border-[#E3E8EF] bg-white px-3 text-[13px] font-semibold text-[#B91C1C] ${FOCUS}`}
            data-testid={`button-remove-${slot}`}
          >
            Remove
          </button>
        ) : null}
        <span className="min-w-0 break-all text-[11px] text-[#4B5563]">{fileNote}</span>
      </div>
      {warnings.map((warning) => (
        <p key={warning} className="m-0 text-[11px] font-semibold text-[#92400E]">
          {warning}
        </p>
      ))}
    </div>
  );
}
