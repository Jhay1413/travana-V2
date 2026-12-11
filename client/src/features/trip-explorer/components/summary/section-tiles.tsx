import type { TripSummaryResponse } from "@shared/trip-explorer/trip-explorer.contract";
import { cn } from "@/lib/utils";
import { SECTIONS, sectionSub, type SectionKey } from "../../lib/trip-summary";
import { FOCUS } from "../styles";

interface SectionTilesProps {
  selected: SectionKey;
  sections: TripSummaryResponse["sections"] | undefined;
  onPick: (key: SectionKey) => void;
}

/** The four section tiles (Everything, Enquiries, Quotes, Bookings), a tablist over the whole filtered set. */
export function SectionTiles({ selected, sections, onPick }: SectionTilesProps) {
  return (
    <div role="tablist" aria-label="Sections" className="grid grid-cols-2 gap-3 md:grid-cols-4">
      {SECTIONS.map((section) => {
        const on = selected === section.key;
        const totals = sections?.[section.key];
        return (
          <button
            key={section.key}
            type="button"
            role="tab"
            aria-selected={on}
            onClick={() => onPick(section.key)}
            data-testid={`tile-trip-${section.key}`}
            className={cn(
              "flex cursor-pointer flex-col items-start gap-0.5 rounded-2xl bg-white px-4 py-3.5 text-left text-[#111827]",
              on ? "border-2 border-[#F59E0B]" : "border border-[#E3E8EF]",
              FOCUS,
            )}
          >
            <span className="flex w-full items-center justify-between">
              <span className="font-semibold">{section.label}</span>
              <span aria-hidden="true" className="size-2.5 rounded-full" style={{ background: section.dot }} />
            </span>
            <span className="text-[26px] font-bold leading-[1.2]">{totals ? totals.count : "—"}</span>
            <span className="text-xs text-[#4B5563]">{sectionSub(section.key, totals)}</span>
          </button>
        );
      })}
    </div>
  );
}
