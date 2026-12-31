import { contrastLabel } from "@shared/agency-profile/brand-theme";
import { contrastRatio } from "@shared/color";
import { isHexColour, normaliseColourInput } from "../lib/profile-form";
import { FOCUS } from "./classes";

interface ColourFieldProps {
  id: "main" | "button" | "text";
  label: string;
  value: string;
  /** The colour used while nothing is set. */
  fallback: string;
  onChange: (value: string) => void;
}

const WHITE = "#FFFFFF";
const INK = "#1F2937";

export function ColourField({ id, label, value, fallback, onChange }: ColourFieldProps) {
  const valid = isHexColour(value);
  const unset = value === "";
  const shown = valid ? value : unset ? fallback : "#CCCCCC";
  const ratio = (a: string, b: string) => contrastRatio(a, b) ?? 1;
  // The text colour is read on white; the other two carry white or dark words, whichever reads better.
  const on = unset ? WHITE : !valid ? INK : id === "text" || ratio(value, WHITE) >= ratio(value, INK) ? WHITE : INK;
  const contrast = valid ? ratio(value, id === "text" ? WHITE : on) : 0;
  const tone = contrast < 3 ? "text-[#B91C1C]" : contrast < 4.5 ? "text-[#92400E]" : "text-[#047857]";

  return (
    <div className="flex min-w-0 flex-col gap-2 rounded-[14px] border border-[#E3E8EF] p-3">
      <div className="grid h-14 place-items-center rounded-[10px] text-[13px] font-bold" style={{ background: shown, color: on }}>
        Aa Book now
      </div>
      <label className="flex items-center gap-2 text-[12px] font-semibold">
        <input
          type="color"
          value={shown.toLowerCase()}
          onChange={(e) => onChange(e.target.value.toUpperCase())}
          className={`h-9 w-10 cursor-pointer rounded-lg border border-[#CBD5E1] bg-white p-0.5 ${FOCUS}`}
        />
        {label}
      </label>
      <input
        type="text"
        value={value}
        onChange={(e) => onChange(normaliseColourInput(e.target.value))}
        placeholder="Not set"
        aria-label={`${label} hex code`}
        className={`box-border h-9 w-full rounded-lg border border-[#CBD5E1] px-2.5 font-mono text-[13px] uppercase ${FOCUS}`}
        data-testid={`input-colour-${id}`}
      />
      <span className={`text-[11px] font-semibold ${unset ? "text-[#4B5563]" : tone}`} data-testid={`text-contrast-${id}`}>
        {valid ? contrastLabel(contrast) : unset ? "Not set" : "Use a code like #2D4262"}
      </span>
    </div>
  );
}
