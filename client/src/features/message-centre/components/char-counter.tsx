import { forwardRef, useId, type ChangeEvent, type ReactNode } from "react";
import { cn } from "@/lib/utils";
import { counterText, limitText } from "../lib/limited-input";
import { FIELD_LABEL, HELP, INPUT, MONO, TEXTAREA } from "./classes";

interface CharCounterProps {
  /** Characters used so far. */
  count: number;
  max: number;
  /** For example "characters" gives "42 of 1,024 characters". */
  unit?: string;
  id?: string;
}

/** The grey "42 of 60" line under a limited field. */
export function CharCounter({ count, max, unit, id }: CharCounterProps) {
  return (
    <span id={id} className={cn(HELP, count >= max && "text-[#B45309]")}>
      {counterText(count, max, unit)}
    </span>
  );
}

interface FieldProps {
  label: ReactNode;
  value: string;
  onChange: (value: string) => void;
  /** Typing and pasting stop at this many characters. */
  max: number;
  placeholder?: string;
  /** Grey help line under the counter. */
  help?: ReactNode;
  /** Monospace text, for template names. */
  mono?: boolean;
  /** Counter unit, for example "characters". Omit for plain "42 of 60". */
  unit?: string;
  disabled?: boolean;
}

/** Single-line field with a counter ("42 of 60"). Pass a ref to reach the input. */
export const LimitedInput = forwardRef<HTMLInputElement, FieldProps>(function LimitedInput(
  { label, value, onChange, max, placeholder, help, mono, unit, disabled },
  ref,
) {
  const counterId = useId();
  return (
    <label className={FIELD_LABEL}>
      {label}
      <input
        ref={ref}
        type="text"
        value={value}
        maxLength={max}
        placeholder={placeholder}
        disabled={disabled}
        aria-describedby={counterId}
        onChange={(e: ChangeEvent<HTMLInputElement>) => onChange(limitText(e.target.value, max))}
        className={cn(INPUT, mono && MONO)}
      />
      <CharCounter id={counterId} count={value.length} max={max} unit={unit} />
      {help ? <span className={HELP}>{help}</span> : null}
    </label>
  );
});

interface TextareaFieldProps extends FieldProps {
  rows?: number;
}

/** Multi-line field with a counter. Pass a ref to read the cursor for DetailChips. */
export const LimitedTextarea = forwardRef<HTMLTextAreaElement, TextareaFieldProps>(function LimitedTextarea(
  { label, value, onChange, max, placeholder, help, unit, rows = 6, disabled },
  ref,
) {
  const counterId = useId();
  return (
    <label className={FIELD_LABEL}>
      {label}
      <textarea
        ref={ref}
        rows={rows}
        value={value}
        maxLength={max}
        placeholder={placeholder}
        disabled={disabled}
        aria-describedby={counterId}
        onChange={(e: ChangeEvent<HTMLTextAreaElement>) => onChange(limitText(e.target.value, max))}
        className={TEXTAREA}
      />
      <CharCounter id={counterId} count={value.length} max={max} unit={unit} />
      {help ? <span className={HELP}>{help}</span> : null}
    </label>
  );
});

