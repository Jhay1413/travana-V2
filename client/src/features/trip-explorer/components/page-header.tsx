import { cn } from "@/lib/utils";
import { AMBER_BUTTON, OUTLINE_BUTTON } from "./styles";

interface PageHeaderProps {
  /** True when the user sees more than their own work. */
  seesTeam: boolean;
  exporting: boolean;
  saving: boolean;
  onExport: () => void;
  onSaveView: () => void;
}

const WIDE_SUBTITLE = "Every enquiry, quote and booking across the agency. Filter, group, sort and save the views you use.";
const OWN_SUBTITLE = "Your enquiries, quotes and bookings.";

export function PageHeader({ seesTeam, exporting, saving, onExport, onSaveView }: PageHeaderProps) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-3.5">
      <div>
        <h1 className="m-0 text-[28px] font-semibold">Trip Explorer</h1>
        <p className="mb-0 mt-1 text-[#4B5563]" data-testid="text-trip-subtitle">
          {seesTeam ? WIDE_SUBTITLE : OWN_SUBTITLE}
        </p>
      </div>
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          onClick={onExport}
          disabled={exporting}
          className={cn(OUTLINE_BUTTON, "inline-flex h-11 items-center gap-2 rounded-xl px-4")}
          data-testid="button-trip-export"
        >
          <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <path d="M12 4v12M7 11l5 5 5-5M5 20h14" />
          </svg>
          Export CSV
        </button>
        <button type="button" onClick={onSaveView} disabled={saving} className={cn(AMBER_BUTTON, "h-11 rounded-xl px-4")} data-testid="button-trip-save-view">
          Save this view
        </button>
      </div>
    </div>
  );
}
