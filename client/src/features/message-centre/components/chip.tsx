import type { ReactNode } from "react";
import { cn } from "@/lib/utils";
import { CHIP_BASE, CHIP_OFF, CHIP_ON, MONO } from "./classes";

interface ChipProps {
  /** Pressed look (navy fill). */
  selected: boolean;
  onClick: () => void;
  children: ReactNode;
  /** Dimmed and not clickable, for example a template Meta has not approved. */
  disabled?: boolean;
  /** Tooltip, used to say why a chip is disabled. */
  title?: string;
  /** Monospace 12px text, for template names. */
  mono?: boolean;
}

/** Round toggle button (channels, template chooser). */
export function Chip({ selected, onClick, children, disabled, title, mono }: ChipProps) {
  return (
    <button
      type="button"
      aria-pressed={selected}
      aria-disabled={disabled || undefined}
      title={title}
      onClick={() => {
        if (!disabled) onClick();
      }}
      className={cn(
        CHIP_BASE,
        selected ? CHIP_ON : CHIP_OFF,
        mono && cn(MONO, "text-[12px]"),
        disabled ? "cursor-not-allowed opacity-55" : "cursor-pointer",
      )}
    >
      {children}
    </button>
  );
}
