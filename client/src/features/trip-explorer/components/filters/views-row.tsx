import type { TripFilters, TripSavedView } from "@shared/trip-explorer/trip-explorer.contract";
import { cn } from "@/lib/utils";
import { normaliseFilters } from "../../lib/trip-query";
import { VIEW_PRESETS } from "../../lib/trip-views";
import { FOCUS, chipClass } from "../styles";

interface ViewsRowProps {
  activeId: string | null;
  saved: readonly TripSavedView[];
  onPick: (filters: TripFilters) => void;
  onRemove: (id: string) => void;
}

/** The "Views" chips: the built-in presets, then the user's own saved views (each with a small remove control). */
export function ViewsRow({ activeId, saved, onPick, onRemove }: ViewsRowProps) {
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      <span className="mr-1 text-xs font-semibold text-[#4B5563]">Views</span>
      {VIEW_PRESETS.map((preset) => (
        <button
          key={preset.id}
          type="button"
          aria-pressed={activeId === preset.id}
          onClick={() => onPick(preset.filters)}
          className={chipClass(activeId === preset.id)}
          data-testid={`chip-trip-view-${preset.id}`}
        >
          {preset.label}
        </button>
      ))}
      {saved.map((view) => {
        const on = activeId === view.id;
        return (
          <span key={view.id} className="inline-flex items-center gap-0.5">
            <button
              type="button"
              aria-pressed={on}
              onClick={() => onPick(normaliseFilters(view.filters))}
              className={chipClass(on)}
              data-testid={`chip-trip-view-${view.id}`}
            >
              {view.name}
            </button>
            <button
              type="button"
              aria-label={`Remove view ${view.name}`}
              onClick={() => onRemove(view.id)}
              className={cn("grid size-8 cursor-pointer place-items-center rounded-full border-0 bg-transparent text-[#4B5563] hover:text-[#B91C1C]", FOCUS)}
              data-testid={`button-trip-view-remove-${view.id}`}
            >
              <svg aria-hidden="true" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round">
                <path d="M6 6l12 12M18 6 6 18" />
              </svg>
            </button>
          </span>
        );
      })}
    </div>
  );
}
