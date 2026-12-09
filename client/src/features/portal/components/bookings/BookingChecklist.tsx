import { cn } from "@/lib/utils";
import { usePortalBookingChecklist } from "../../api/use-portal-booking-checklist";
import { buildChecklist } from "../../lib/booking-paperwork";
import { Eyebrow, PortalSection, SplitHeading } from "../brand";

/**
 * The design's "Getting ready / Before you go." list: the five steps the server works out for this booking, the same
 * ones the agency sees. While they load, or if they fail, the section is left out rather than guessed.
 */
export function BookingChecklist({ bookingId }: { bookingId: string }) {
  const checklist = usePortalBookingChecklist(bookingId);
  const rows = buildChecklist(checklist.data?.steps ?? null);
  if (rows.length === 0) return null;

  return (
    <PortalSection aria-labelledby="booking-ready" className="pb-6 pt-[72px]" data-testid="booking-checklist">
      <Eyebrow className="mb-3.5">Getting ready</Eyebrow>
      <SplitHeading id="booking-ready" lead="Before" italic="you go." className="mb-[26px]" />
      <ol>
        {rows.map((row) => (
          <li key={row.key} className="flex gap-5 border-t border-border py-[22px]" data-testid={`checklist-${row.key}`} data-done={row.done ? "true" : "false"}>
            <div className="portal-serif w-7 flex-none text-[22px] portal-text-amber-ink">{row.numeral}</div>
            <div className="flex min-w-0 flex-1 flex-col gap-1.5 [overflow-wrap:anywhere]">
              <div className="portal-serif text-[22px] font-medium text-primary">{row.label}</div>
              <div className="text-sm leading-[1.6] text-muted-foreground">{row.note}</div>
            </div>
            <div className={cn("flex-none whitespace-nowrap pt-[7px] text-[10px] uppercase tracking-[0.22em]", row.done ? "portal-text-amber-ink" : "text-muted-foreground")} data-testid={`checklist-status-${row.key}`}>
              {row.status}
            </div>
          </li>
        ))}
      </ol>
      <div className="border-t border-border" />
    </PortalSection>
  );
}
