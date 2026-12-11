import { cn } from "@/lib/utils";
import { SEGMENT_BASE, SEGMENT_OFF, SEGMENT_ON, SEGMENTED } from "./classes";

export interface SegmentedOption<T extends string> {
  value: T;
  label: string;
  disabled?: boolean;
}

interface SegmentedProps<T extends string> {
  value: T;
  options: readonly SegmentedOption<T>[];
  onChange: (value: T) => void;
  /** Names the group for screen readers, for example "Category". */
  ariaLabel: string;
}

/** Pill-in-a-tray choice of one (Utility / Marketing, The shop / The client's agent). */
export function Segmented<T extends string>({ value, options, onChange, ariaLabel }: SegmentedProps<T>) {
  return (
    <div role="group" aria-label={ariaLabel} className={SEGMENTED}>
      {options.map((option) => {
        const on = option.value === value;
        return (
          <button
            key={option.value}
            type="button"
            aria-pressed={on}
            disabled={option.disabled}
            onClick={() => onChange(option.value)}
            className={cn(SEGMENT_BASE, on ? SEGMENT_ON : SEGMENT_OFF, option.disabled && "cursor-not-allowed opacity-60")}
          >
            {option.label}
          </button>
        );
      })}
    </div>
  );
}
