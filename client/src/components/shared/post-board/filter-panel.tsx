import type { ReactNode } from "react";
import { cn } from "@/lib/utils";
import { FOCUS } from "./classes";

export interface FilterPanelProps {
  hasActive: boolean;
  onClearAll: () => void;
  testId: string;
  /** The FilterGroups. */
  children: ReactNode;
}

/** The sticky "Filters" panel with its "Clear all". */
export function FilterPanel({ hasActive, onClearAll, testId, children }: FilterPanelProps) {
  return (
    <aside aria-label="Filters" className="flex flex-col gap-4 rounded-[18px] border border-[#E3E8EF] bg-white p-4 lg:sticky lg:top-3 lg:w-[250px] lg:flex-none" data-testid={testId}>
      <div className="flex items-center justify-between">
        <h2 className="m-0 text-[16px] font-semibold">Filters</h2>
        <button
          type="button"
          onClick={onClearAll}
          disabled={!hasActive}
          className={cn("min-h-8 border-0 bg-transparent py-1 text-[12px] font-semibold", FOCUS, hasActive ? "cursor-pointer text-[#B45309]" : "cursor-default text-[#9CA3AF]")}
          data-testid="button-clear-filters"
        >
          Clear all
        </button>
      </div>
      {children}
    </aside>
  );
}

export interface FilterGroupProps {
  label: string;
  note?: string;
  children: ReactNode;
}

export function FilterGroup({ label, note = "", children }: FilterGroupProps) {
  return (
    <div role="group" aria-label={label} className="border-t border-[#F1F4F8] pt-3">
      <div className="mb-2 flex items-baseline justify-between">
        <span className="text-[12px] font-semibold text-[#1F2937]">{label}</span>
        <span className="text-[11px] text-[#4B5563]">{note}</span>
      </div>
      {children}
    </div>
  );
}

export interface FilterOption {
  label: string;
  /** Shown on the right when the server gives one. */
  count?: number;
  on: boolean;
  /** Dimmed and not clickable. */
  off?: boolean;
}

export interface OptionRowProps {
  option: FilterOption;
  onPick: () => void;
  testId: string;
}

export function OptionRow({ option, onPick, testId }: OptionRowProps) {
  return (
    <button
      type="button"
      aria-pressed={option.on}
      disabled={option.off}
      onClick={onPick}
      className={cn(
        "flex min-h-[34px] items-center gap-2.5 rounded-lg border-0 px-1.5 text-[13px] text-[#1F2937]",
        FOCUS,
        option.off ? "cursor-default opacity-40" : "cursor-pointer",
        option.on ? "bg-[#F8FAFC]" : "bg-transparent",
      )}
      data-testid={testId}
    >
      <span
        className={cn(
          "grid h-[18px] w-[18px] flex-none place-items-center rounded-[5px] text-[12px] font-bold",
          option.on ? "border-[1.5px] border-[#1F2D44] bg-[#1F2D44] text-white" : "border-[1.5px] border-[#CBD5E1] bg-white",
        )}
      >
        {option.on ? "✓" : ""}
      </span>
      <span className="flex-1 text-left">{option.label}</span>
      {option.count !== undefined && <span className="text-[11px] text-[#4B5563]">{option.count}</span>}
    </button>
  );
}

export interface PanelInputProps {
  type: "search" | "date";
  label: string;
  value: string;
  onChange: (value: string) => void;
  testId: string;
  placeholder?: string;
  min?: string;
  max?: string;
}

/** A text or date box inside the panel. */
export function PanelInput({ type, label, value, onChange, testId, placeholder, min, max }: PanelInputProps) {
  return (
    <input
      type={type}
      aria-label={label}
      placeholder={placeholder}
      value={value}
      min={min}
      max={max}
      onChange={(e) => onChange(e.target.value)}
      className={cn("mb-2 box-border h-[38px] w-full rounded-[10px] border border-[#CBD5E1] px-2.5 text-[13px]", FOCUS)}
      data-testid={testId}
    />
  );
}

/** "Show all N" / "Show fewer" under a long option list. */
export function PanelMoreButton({ label, onClick, testId }: { label: string; onClick: () => void; testId: string }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn("mt-1 min-h-8 cursor-pointer border-0 bg-transparent py-1 text-[12px] font-semibold text-[#B45309]", FOCUS)}
      data-testid={testId}
    >
      {label}
    </button>
  );
}
