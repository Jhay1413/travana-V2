import { useState } from "react";
import { BedDouble, Plane, Tag, type LucideIcon } from "lucide-react";
import { cn } from "@/lib/utils";
import type { QuoteDisplay } from "@/features/quote/components/quote-types";
import type { EnrichedBooking, EnrichedQuote } from "@/features/quote/types";
import { holidayKind } from "@/features/client/lib/holiday-kind";
import { tripTabLabel } from "@/features/client/lib/holiday-variant";
import type { EditSection } from "@/features/client/components/holiday/holiday-detail.types";
import { HOLIDAY_SIDE_CARD } from "@/features/client/components/holiday/holiday-styles";
import { MoneyBody } from "@/features/client/components/holiday/money-card";
import { TripBody } from "@/features/client/components/holiday/trip-card";

type Tab = "trip" | "costings";

const COSTINGS_TAB = { value: "costings", label: "Costings", Icon: Tag } as const;

export interface TripCostingsCardProps {
  display: QuoteDisplay;
  raw: EnrichedQuote | EnrichedBooking;
  mode: "quote" | "booking";
  /** Opens the edit drawer (optionally at a section); omitted when read-only. */
  onEdit?: (section?: EditSection) => void;
}

/** Right-column card with two tabs: the trip timeline and the team-only costings (price and profit). */
export function TripCostingsCard({ display, raw, mode, onEdit }: TripCostingsCardProps) {
  const [tab, setTab] = useState<Tab>("trip");
  const kind = holidayKind(display.packageType);
  const tripLabel = tripTabLabel(kind);
  const TripIcon: LucideIcon = kind === "hotel-only" ? BedDouble : Plane;
  const tabs = [{ value: "trip", label: tripLabel, Icon: TripIcon }, COSTINGS_TAB] as const;
  return (
    <section
      className={HOLIDAY_SIDE_CARD}
      aria-label={kind === "package" || kind === "hot-tub" || kind === "cruise" ? "The trip and costings" : `${tripLabel} and costings`}
      data-testid="holiday-trip-costings-card"
    >
      <div role="tablist" aria-label="Trip and costings" className="-mt-1 mb-3 flex border-b border-social-border">
        {tabs.map(({ value, label, Icon }) => {
          const selected = tab === value;
          return (
            <button
              key={value}
              type="button"
              role="tab"
              aria-selected={selected}
              onClick={() => setTab(value)}
              className={cn(
                "-mb-px inline-flex flex-1 items-center justify-center gap-1.5 whitespace-nowrap rounded-t-[10px] border-b-[3px] px-2.5 py-2 text-[13px] font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary",
                selected ? "border-social-navy text-social-navy" : "border-transparent text-qp-muted hover:text-foreground",
              )}
              data-testid={`holiday-trip-costings-tab-${value}`}
            >
              <Icon className="size-3.5" aria-hidden />
              {label}
            </button>
          );
        })}
      </div>
      <div role="tabpanel" aria-label={tab === "trip" ? tripLabel : "Costings"}>
        {tab === "trip" ? <TripBody display={display} onEdit={onEdit} noun={mode} /> : <MoneyBody raw={raw} mode={mode} />}
      </div>
    </section>
  );
}
