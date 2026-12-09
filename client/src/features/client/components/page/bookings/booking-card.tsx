import type { BookingChecklistCard, BookingDocFile, BookingDocSection } from "@shared/booking-checklist";
import { ChevronDown } from "lucide-react";
import { cn } from "@/lib/utils";
import {
  STATUS_LABEL,
  STATUS_PILL_CLASS,
  bookingHeaderLine,
  bookingKicker,
  progressText,
  type StepButton,
} from "@/features/client/lib/booking-checklist-view";
import { BookingChecklistSteps } from "./booking-checklist-steps";
import { BookingDocuments } from "./booking-documents";
import { BookingHistory } from "./booking-history";
import { BookingPassengers } from "./booking-passengers";

export interface BookingCardActions {
  onStep: (bookingId: string, button: StepButton) => void;
  onSavePassengers: (bookingId: string, passengerIds: string[]) => Promise<boolean>;
  onUpload: (bookingId: string, section: Exclude<BookingDocSection, "other">, files: File[], onProgress: (percent: number) => void) => Promise<string | null>;
  onSetVisible: (bookingId: string, fileId: string, clientVisible: boolean) => void;
  onDelete: (bookingId: string, file: BookingDocFile) => void;
  onGoToDetails: () => void;
}

interface BookingCardProps {
  card: BookingChecklistCard;
  open: boolean;
  onToggle: () => void;
  /** The page is read-only (social media manager, deleted client): the server's canEdit is applied on top. */
  pageReadOnly: boolean;
  busy: boolean;
  pendingFileIds: ReadonlySet<string>;
  now: Date;
  actions: BookingCardActions;
}

/** One booking: a header that always shows (kicker, title, line, status, five bars) and a body with the checklist, passengers, documents and history. */
export function BookingCard({ card, open, onToggle, pageReadOnly, busy, pendingFileIds, now, actions }: BookingCardProps) {
  const id = card.bookingId;
  const readOnly = pageReadOnly || !card.canEdit;
  const kicker = bookingKicker(card);

  return (
    <div
      className={cn("rounded-2xl border bg-card", open ? "border-[#FCD34D] shadow-[0_6px_18px_rgba(245,158,11,0.10)]" : "border-[#E5E7EB]")}
      data-testid={`booking-card-${id}`}
      data-status={card.status}
      data-open={open ? "true" : "false"}
      data-read-only={readOnly ? "true" : "false"}
    >
      <button
        type="button"
        onClick={onToggle}
        aria-expanded={open}
        data-testid={`booking-toggle-${id}`}
        className="flex w-full flex-col gap-2.5 rounded-2xl border-0 bg-transparent p-4 text-left text-inherit"
      >
        <span className="flex w-full items-start justify-between gap-2.5">
          <span className="min-w-0">
            {kicker && (
              <span className="block break-words text-[11px] font-semibold tracking-[0.06em] text-[#B45309]" data-testid={`booking-kicker-${id}`}>
                {kicker}
              </span>
            )}
            <span className="mt-0.5 block break-words text-[16px] font-semibold" data-testid={`booking-title-${id}`}>
              {card.title}
            </span>
            <span className="mt-0.5 block text-[12px] text-[#4B5563] dark:text-muted-foreground" data-testid={`booking-line-${id}`}>
              {bookingHeaderLine(card)}
            </span>
          </span>
          <span
            className={cn("h-fit whitespace-nowrap rounded-full px-2.5 py-1 text-[11px] font-semibold", STATUS_PILL_CLASS[card.status])}
            data-testid={`booking-status-${id}`}
          >
            {STATUS_LABEL[card.status]}
          </span>
        </span>
        <span className="flex w-full items-center gap-2.5">
          <span aria-hidden="true" className="flex flex-1 gap-1">
            {card.steps.map((s) => (
              <span key={s.key} className={cn("h-1.5 flex-1 rounded-full", s.done ? "bg-[#F59E0B]" : "bg-[#E5E7EB] dark:bg-muted")} />
            ))}
          </span>
          <span className="whitespace-nowrap text-[12px] font-semibold text-[#374151] dark:text-foreground" data-testid={`booking-progress-${id}`}>
            {progressText(card.doneCount)}
          </span>
          <ChevronDown className={cn("h-4 w-4 text-[#4B5563] transition-transform", open && "rotate-180")} aria-hidden="true" />
        </span>
      </button>

      {open && (
        <div className="flex flex-col gap-[18px] px-4 pb-4" data-testid={`booking-body-${id}`}>
          <BookingChecklistSteps
            bookingId={id}
            steps={card.steps}
            readOnly={readOnly}
            busy={busy}
            onGoToDetails={actions.onGoToDetails}
            onAction={(button) => actions.onStep(id, button)}
          />
          <BookingPassengers
            bookingId={id}
            chips={card.passengers}
            partySize={card.partySize}
            passengerCount={card.passengerCount}
            readOnly={readOnly}
            busy={busy}
            onGoToDetails={actions.onGoToDetails}
            onSave={(ids) => actions.onSavePassengers(id, ids)}
          />
          <BookingDocuments
            bookingId={id}
            groups={card.documents}
            readOnly={readOnly}
            now={now}
            pendingFileIds={pendingFileIds}
            onUpload={(section, files, onProgress) => actions.onUpload(id, section, files, onProgress)}
            onSetVisible={(fileId, visible) => actions.onSetVisible(id, fileId, visible)}
            onDelete={(file) => actions.onDelete(id, file)}
          />
          <BookingHistory bookingId={id} entries={card.history} now={now} />
        </div>
      )}
    </div>
  );
}
