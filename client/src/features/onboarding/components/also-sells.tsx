import { useId } from "react";
import { Checkbox } from "@/components/ui/checkbox";

/** Width of the "Also sells" column in the people tables, so every row lines up whether or not it has the tick. */
export const SELLS_SLOT = "flex w-[104px] flex-none items-center gap-2 text-[12px]";

export const SELLS_HELP = "Tick Also sells for a manager who sells too, so you can set them a target.";

interface SellsCheckboxProps {
  /** The visible words beside the box. */
  text: string;
  ariaLabel: string;
  testId: string;
  checked: boolean;
  disabled?: boolean | undefined;
  onChange: (checked: boolean) => void;
}

export function SellsCheckbox({ text, ariaLabel, testId, checked, disabled, onChange }: SellsCheckboxProps) {
  const id = useId();
  return (
    <>
      <Checkbox
        id={id}
        aria-label={ariaLabel}
        data-testid={testId}
        checked={checked}
        disabled={disabled}
        onCheckedChange={(value) => onChange(value === true)}
      />
      <label htmlFor={id} className="whitespace-nowrap">
        {text}
      </label>
    </>
  );
}
