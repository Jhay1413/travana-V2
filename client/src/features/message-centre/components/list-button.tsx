import type { ReactNode } from "react";
import { cn } from "@/lib/utils";
import { LIST_BUTTON_BASE, LIST_BUTTON_OFF, LIST_BUTTON_ON } from "./classes";

interface ListButtonProps {
  selected: boolean;
  onClick: () => void;
  /** Usually a title row and a small grey second line. */
  children: ReactNode;
}

/** One row in the Templates / Ready-made updates lists. The selected one has an amber border. */
export function ListButton({ selected, onClick, children }: ListButtonProps) {
  return (
    <button
      type="button"
      aria-pressed={selected}
      onClick={onClick}
      className={cn(LIST_BUTTON_BASE, selected ? LIST_BUTTON_ON : LIST_BUTTON_OFF)}
    >
      {children}
    </button>
  );
}
