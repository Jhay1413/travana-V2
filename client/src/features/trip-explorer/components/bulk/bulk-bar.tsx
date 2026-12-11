import { cn } from "@/lib/utils";
import { FOCUS } from "../styles";

interface BulkBarProps {
  count: number;
  canReassign: boolean;
  onExportSelected: () => void;
  onReassign: () => void;
  onClear: () => void;
}

const ACTION = cn(
  "min-h-10 cursor-pointer rounded-[10px] border border-white/30 bg-white/[0.08] px-3.5 font-semibold text-white",
  FOCUS,
);

/** "<n> selected" with the bulk actions: Export selected (everyone) and Reassign agent (managers and admins). */
export function BulkBar({ count, canReassign, onExportSelected, onReassign, onClear }: BulkBarProps) {
  if (count === 0) return null;
  return (
    <div className="flex flex-wrap items-center gap-2.5 rounded-[14px] bg-[#1F2D44] px-3.5 py-2.5 text-white" data-testid="bar-trip-bulk">
      <b className="font-semibold">{count} selected</b>
      <span className="flex-1" />
      <button type="button" onClick={onExportSelected} className={ACTION} data-testid="button-trip-export-selected">
        Export selected
      </button>
      {canReassign && (
        <button type="button" onClick={onReassign} className={ACTION} data-testid="button-trip-reassign">
          Reassign agent
        </button>
      )}
      <button type="button" onClick={onClear} className={cn("min-h-10 cursor-pointer border-0 bg-transparent px-2.5 font-semibold text-[#FDE68A]", FOCUS)} data-testid="button-trip-clear-selection">
        Clear
      </button>
    </div>
  );
}
