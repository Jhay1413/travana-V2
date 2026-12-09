import { useMemo } from "react";
import { formatUKDate, type QuoteDisplay } from "@/features/quote/components/quote-types";
import { cn } from "@/lib/utils";
import { buildTripExtras, buildTripStops, mergeTripItems } from "@/features/client/lib/trip-timeline";
import { holidayKind } from "@/features/client/lib/holiday-kind";
import { tripNotice, variantSubtitle, type NoticeButtonKey } from "@/features/client/lib/holiday-variant";
import type { EditSection } from "@/features/client/components/holiday/holiday-detail.types";
import { TripStop } from "@/features/client/components/holiday/trip-stop";
import { HOLIDAY_BTN, HOLIDAY_BTN_GHOST } from "@/features/client/components/holiday/holiday-styles";
import { TruncateTip } from "@/features/client/components/holiday/truncate-tip";

export interface TripBodyProps {
  display: QuoteDisplay;
  /** Opens the edit drawer (optionally at a section). When omitted (read-only) there is no Edit button and no notice buttons. */
  onEdit?: (section?: EditSection) => void;
  /** Which kind of record this is; the notice says "in this quote" or "in this booking". */
  noun?: "quote" | "booking";
}

const NOTICE_TEST_IDS: Record<NoticeButtonKey, string> = {
  "add-flights": "holiday-trip-notice-add-flights",
  "add-transfer": "holiday-trip-notice-add-transfer",
  "add-hotel": "holiday-trip-notice-add-hotel",
};

/** Body of the first tab ("The Trip" / "The stay" / "The journey"): start-to-finish line, then the itinerary as a vertical timeline and any add-ons. */
export function TripBody({ display, onEdit, noun = "quote" }: TripBodyProps) {
  const kind = holidayKind(display.packageType);
  const stops = useMemo(() => buildTripStops(display), [display]);
  const extras = useMemo(() => buildTripExtras(display), [display]);
  const all = useMemo(() => mergeTripItems(stops, extras), [stops, extras]);
  const notice = tripNotice(display, kind, Boolean(onEdit), noun);

  const subtitle =
    variantSubtitle(display, kind) ??
    [
      "Start to finish",
      display.travelDate && display.returnDate ? `${formatUKDate(display.travelDate)} to ${formatUKDate(display.returnDate)}` : "",
      display.nights > 0 ? `${display.nights} nights` : "",
    ]
      .filter(Boolean)
      .join(" · ");

  return (
    <div data-testid="holiday-trip-card">
      <TruncateTip as="div" text={subtitle} className="mb-3 text-xs text-qp-muted" />
      {all.length === 0 ? (
        <div className="flex flex-col items-center gap-2 py-5 text-center text-[13px] text-qp-muted" data-testid="trip-empty">
          <p>No itinerary lines yet.</p>
          {onEdit && (
            <button type="button" className={HOLIDAY_BTN_GHOST} onClick={() => onEdit()}>
              Edit
            </button>
          )}
        </div>
      ) : (
        <ol className="flex flex-col">
          {all.map((stop, i) => (
            <TripStop key={stop.id} stop={stop} isLast={i === all.length - 1} />
          ))}
        </ol>
      )}
      {notice && (
        <div
          className="mt-[18px] flex flex-wrap items-center gap-2.5 rounded-xl border border-dashed border-slate-300 bg-slate-50 px-4 py-3.5 text-[13px] text-[#374151]"
          data-testid="holiday-trip-notice"
        >
          <span className="min-w-[220px] flex-1">{notice.text}</span>
          {onEdit &&
            notice.buttons.map((button) => (
              <button
                key={button.key}
                type="button"
                className={cn(HOLIDAY_BTN, "min-h-9 px-3.5")}
                onClick={() => onEdit("extras")}
                data-testid={NOTICE_TEST_IDS[button.key]}
              >
                {button.label}
              </button>
            ))}
        </div>
      )}
    </div>
  );
}
