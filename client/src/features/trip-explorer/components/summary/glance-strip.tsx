import type { TripTotals } from "@shared/trip-explorer/trip-explorer.contract";
import { glanceItems } from "../../lib/trip-summary";
import { CARD } from "../styles";
import { cn } from "@/lib/utils";

/** "What you're looking at": totals for everything the filters match, not just the page on screen. */
export function GlanceStrip({ totals }: { totals: TripTotals | undefined }) {
  return (
    <section aria-labelledby="trip-glance" className={cn(CARD, "flex flex-wrap items-center gap-x-7 gap-y-2.5 px-[18px] py-3.5")}>
      <h2 id="trip-glance" className="m-0 text-sm font-semibold">
        What you're looking at
      </h2>
      <dl className="m-0 flex flex-1 flex-wrap gap-x-7 gap-y-2">
        {glanceItems(totals).map((item) => (
          <div key={item.key} className="flex items-baseline gap-2" data-testid={`glance-trip-${item.key}`}>
            <dt className="text-xs text-[#4B5563]">{item.label}</dt>
            <dd className="m-0 font-semibold">{item.value}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}
