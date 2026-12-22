import { AlertTriangle, Info, Loader2, X } from "lucide-react";
import { alreadyInTravanaNotice, fillSummaryLine } from "@/features/isell-import";
import type { FillButtonState } from "@/features/isell-import";
import { FormButton } from "@/components/shared/form-shell";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { unresolvedLines } from "@/features/booking/lib/isell-fill";
import type { FillResult } from "./hooks/use-fill-from-isell";

/** "Fill from iSell", next to the HAY reference. Hidden when the agency's iSell is off; disabled with the reason when not usable. */
export function FillFromIsellButton({ state, busy, onClick }: { state: FillButtonState; busy: boolean; onClick: () => void }) {
  if (!state.show) return null;
  const button = (
    <FormButton small style={{ height: 42 }} disabled={state.disabled} onClick={onClick} data-testid="fill-from-isell">
      {busy ? <Loader2 size={14} className="animate-spin" aria-hidden="true" /> : null}
      {busy ? "Reading iSell…" : "Fill from iSell"}
    </FormButton>
  );
  if (!state.reason) return button;
  // A disabled button gets no pointer events, so the tooltip hangs on a wrapper.
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <span className="inline-flex" tabIndex={0}>
          {button}
        </span>
      </TooltipTrigger>
      <TooltipContent className="max-w-xs">{state.reason}</TooltipContent>
    </Tooltip>
  );
}

/** One question, asked once, before iSell replaces details the staff already entered. */
export function ReplaceDetailsDialog({ confirm }: { confirm: { labels: string[]; cleared: string[]; replace: () => void; keep: () => void } | null }) {
  return (
    <AlertDialog open={!!confirm} onOpenChange={(open) => !open && confirm?.keep()}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Replace the details in this form with iSell's?</AlertDialogTitle>
          <AlertDialogDescription>
            iSell's values will replace what is in: {confirm?.labels.join(", ")}.
            {confirm && confirm.cleared.length > 0 ? ` Cleared, because iSell has nothing for it: ${confirm.cleared.join(", ")}.` : ""} Nothing is saved until you press Save.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel data-testid="fill-from-isell-keep">Keep my details</AlertDialogCancel>
          <AlertDialogAction onClick={() => confirm?.replace()} data-testid="fill-from-isell-replace">
            Replace details
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

/** After a fill: the summary line, what to check, the payments note and (prominently) a HAY that is already in Travana. */
export function FillFromIsellNotice({ result, onDismiss }: { result: FillResult; onDismiss: () => void }) {
  const { preview } = result;
  const lines = unresolvedLines(preview);
  const already = alreadyInTravanaNotice(preview.alreadyInTravana);
  return (
    <div style={{ padding: "12px 28px", borderBottom: "1px solid #E3E8EF", background: "#fff", flex: "none" }} data-testid="fill-from-isell-notice">
      {already ? (
        <div className="mb-2 flex items-start gap-2 rounded-[10px] border border-[#FCA5A5] bg-[#FEF2F2] px-3 py-2 text-[13px] font-medium text-[#B91C1C]" role="alert" data-testid="fill-from-isell-already">
          <AlertTriangle size={16} className="mt-0.5 shrink-0" aria-hidden="true" />
          <span>
            {already.text}
            {already.bookingId ? (
              <>
                {" "}
                <a href={`/bookings/${already.bookingId}`} target="_blank" rel="noreferrer" className="underline">
                  Open that booking
                </a>
                .
              </>
            ) : null}{" "}
            Saving this form will create a second booking with the same HAY.
          </span>
        </div>
      ) : null}
      <div className="flex items-start gap-2">
        <Info size={16} color="#D97706" className="mt-0.5 shrink-0" aria-hidden="true" />
        <div className="min-w-0 flex-1 text-[13px] text-[#1F2937]">
          <div className="font-semibold" data-testid="fill-from-isell-summary">
            {fillSummaryLine(lines.length)}
          </div>
          {lines.length > 0 ? (
            <ul className="mt-1 list-disc space-y-0.5 pl-5 text-[#6B7686]">
              {lines.map((l, i) => (
                <li key={`${l.label}-${i}`}>
                  <span className="font-medium text-[#1F2937]">{l.label}</span>
                  {l.isellValue ? ` (iSell: ${l.isellValue})` : ""}: {l.message}
                </li>
              ))}
            </ul>
          ) : null}
          {preview.notes.map((n) => (
            <div key={n} className="mt-1 text-[#6B7686]">
              {n}
            </div>
          ))}
        </div>
        <button type="button" onClick={onDismiss} aria-label="Dismiss" className="text-black/40 transition hover:text-black/70">
          <X className="h-3.5 w-3.5" />
        </button>
      </div>
    </div>
  );
}
