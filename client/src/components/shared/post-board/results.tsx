import { Search } from "lucide-react";
import { Spinner } from "@/components/ui/spinner";
import { cn } from "@/lib/utils";
import { FOCUS } from "./classes";

export interface BoardSearchBoxProps {
  label: string;
  placeholder: string;
  value: string;
  onChange: (value: string) => void;
  testId: string;
}

export function BoardSearchBox({ label, placeholder, value, onChange, testId }: BoardSearchBoxProps) {
  return (
    <label className="flex h-11 flex-[1_1_260px] items-center gap-2 rounded-xl border border-[#CBD5E1] bg-white px-3">
      <Search className="h-4 w-4 text-[#4B5563]" aria-hidden="true" />
      <span className="sr-only">{label}</span>
      <input
        type="search"
        placeholder={placeholder}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="min-w-0 flex-1 border-0 bg-transparent text-[14px] outline-none"
        data-testid={testId}
      />
    </label>
  );
}

/** One active filter; pressing it removes it. */
export function RemovablePill({ label, ariaLabel, onRemove, testId }: { label: string; ariaLabel: string; onRemove: () => void; testId: string }) {
  return (
    <button
      type="button"
      onClick={onRemove}
      aria-label={ariaLabel}
      className={cn("inline-flex min-h-8 cursor-pointer items-center gap-1.5 rounded-full border border-[#FDE68A] bg-[#FFFBEB] px-2.5 text-[12px] font-semibold text-[#92400E]", FOCUS)}
      data-testid={testId}
    >
      {label}
      <span aria-hidden="true" className="text-[14px]">×</span>
    </button>
  );
}

export interface EmptyResultsProps {
  title: string;
  hint: string;
  /** Adds the "Clear all filters" button. */
  onClear?: () => void;
  testId: string;
}

export function EmptyResults({ title, hint, onClear, testId }: EmptyResultsProps) {
  return (
    <div className="rounded-[18px] border border-dashed border-[#CBD5E1] bg-white p-8 text-center" data-testid={testId}>
      <div className="text-[16px] font-semibold">{title}</div>
      <p className="m-0 mb-3 mt-1 text-[#4B5563]">{hint}</p>
      {onClear && (
        <button
          type="button"
          onClick={onClear}
          className={cn("h-11 cursor-pointer rounded-xl border-0 bg-[#F59E0B] px-[18px] font-bold text-[#1F2D44]", FOCUS)}
          data-testid="button-clear-all-filters"
        >
          Clear all filters
        </button>
      )}
    </div>
  );
}

export interface ShowMoreFooterProps {
  /** "Showing 24 of 80" and the bar; left out when the total is not known. */
  progress?: { text: string; percent: number };
  label: string;
  busy: boolean;
  onClick: () => void;
}

export function ShowMoreFooter({ progress, label, busy, onClick }: ShowMoreFooterProps) {
  return (
    <div className="flex flex-col items-center gap-1.5 pt-1.5">
      {progress && (
        <>
          <span className="text-[12px] text-[#4B5563]" data-testid="text-shown-count">{progress.text}</span>
          <span className="block h-1 w-[220px] overflow-hidden rounded-full bg-[#E3E8EF]">
            <span className="block h-full rounded-full bg-[#F59E0B]" style={{ width: `${progress.percent}%` }} />
          </span>
        </>
      )}
      <button
        type="button"
        disabled={busy}
        onClick={onClick}
        className={cn("mt-1.5 inline-flex h-11 cursor-pointer items-center gap-2 rounded-xl border border-[#CBD5E1] bg-white px-5 font-semibold disabled:cursor-default disabled:opacity-60", FOCUS)}
        data-testid="button-show-more"
      >
        {busy && <Spinner className="h-4 w-4" />}
        {label}
      </button>
    </div>
  );
}
