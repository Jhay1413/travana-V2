import { useState } from "react";
import type { BookingPassengerChip } from "@shared/booking-checklist";
import { Loader2 } from "lucide-react";
import { cn } from "@/lib/utils";
import { canSavePick, chipLabel, headCountLine, initialPick, togglePick } from "@/features/client/lib/booking-checklist-view";

interface BookingPassengersProps {
  bookingId: string;
  chips: BookingPassengerChip[];
  partySize: number;
  passengerCount: number;
  readOnly: boolean;
  busy: boolean;
  onGoToDetails: () => void;
  /** Resolves true when the list was saved. */
  onSave: (passengerIds: string[]) => Promise<boolean>;
}

const LINK = "border-0 bg-transparent p-0 py-1.5 text-[12px] font-semibold text-[#B45309] hover:text-[#92400E] hover:underline";

/** Who is travelling on this booking, and (for staff who can edit) a way to change it among the client's saved passengers. */
export function BookingPassengers({ bookingId, chips, partySize, passengerCount, readOnly, busy, onGoToDetails, onSave }: BookingPassengersProps) {
  const [picking, setPicking] = useState(false);
  const [selected, setSelected] = useState<string[]>([]);
  const travelling = chips.filter((c) => c.onBooking);
  // With only one saved passenger there is nothing to choose between.
  const canChange = !readOnly && chips.length > 1;
  const headCount = headCountLine(partySize, picking ? selected.length : passengerCount);

  const startPicking = () => {
    setSelected(initialPick(chips));
    setPicking(true);
  };
  const save = async () => {
    if (await onSave(selected)) setPicking(false);
  };

  return (
    <div data-testid={`booking-passengers-${bookingId}`}>
      <div className="mb-2 text-[13px] font-semibold">Passengers on this booking</div>
      {picking ? (
        <div className="flex flex-wrap gap-1.5" role="group" aria-label="Who is travelling">
          {chips.map((c) => {
            const on = selected.includes(c.id);
            return (
              <button
                key={c.id}
                type="button"
                aria-pressed={on}
                disabled={busy}
                onClick={() => setSelected((s) => togglePick(s, c.id))}
                data-testid={`booking-pick-${bookingId}-${c.id}`}
                className={cn(
                  "min-h-9 rounded-[10px] border px-2.5 text-[12px] font-semibold transition",
                  on ? "border-[#F59E0B] bg-[#FFFBEB] text-[#B45309]" : "border-[#E5E7EB] bg-white text-[#374151] dark:bg-card dark:text-foreground",
                )}
              >
                {c.name}
              </button>
            );
          })}
        </div>
      ) : (
        <div className="flex flex-wrap gap-1.5">
          {travelling.map((c) => (
            <span
              key={c.id}
              data-testid={`booking-chip-${bookingId}-${c.id}`}
              data-on-booking="true"
              data-ready={c.ready ? "true" : "false"}
              className={cn("max-w-full break-words rounded-full px-2.5 py-1.5 text-[12px] font-medium", c.ready ? "bg-[#F1F4F8] text-[#111827] dark:bg-muted dark:text-foreground" : "bg-[#FEF3C7] text-[#92400E]")}
            >
              {chipLabel(c)}
            </span>
          ))}
        </div>
      )}
      {headCount && (
        <div className="mt-2 rounded-[10px] bg-[#FEF3C7] px-3 py-2 text-[12px] font-semibold text-[#92400E]" role="status" data-testid={`booking-headcount-${bookingId}`}>
          {headCount}
        </div>
      )}
      {picking ? (
        <div className="mt-2 flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={!canSavePick(selected) || busy}
            onClick={() => void save()}
            data-testid={`booking-pick-save-${bookingId}`}
            className="inline-flex h-9 items-center gap-1.5 rounded-[10px] border-0 bg-[#F59E0B] px-4 text-[12px] font-bold text-[#111827] transition hover:bg-[#E08F00] disabled:cursor-not-allowed disabled:opacity-50"
          >
            {busy && <Loader2 className="h-3 w-3 animate-spin" aria-hidden="true" />}
            Save
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => setPicking(false)}
            data-testid={`booking-pick-cancel-${bookingId}`}
            className="h-9 rounded-[10px] border border-[#CBD5E1] bg-white px-3.5 text-[12px] font-semibold text-[#374151] disabled:opacity-50 dark:bg-card dark:text-foreground"
          >
            Cancel
          </button>
          {!canSavePick(selected) && (
            <span className="text-[12px] text-[#B91C1C]" data-testid={`booking-pick-error-${bookingId}`}>
              Pick at least one traveller.
            </span>
          )}
        </div>
      ) : (
        !readOnly && (
          <div className="mt-1.5 flex flex-wrap items-center gap-x-4">
            <button type="button" onClick={onGoToDetails} className={LINK} data-testid={`booking-edit-passports-${bookingId}`}>
              Edit passport details in Client details
            </button>
            {canChange && (
              <button type="button" onClick={startPicking} className={LINK} data-testid={`booking-change-travellers-${bookingId}`}>
                Change who&apos;s travelling
              </button>
            )}
          </div>
        )
      )}
    </div>
  );
}
