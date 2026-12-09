import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Spinner } from "@/components/ui/spinner";
import { useToast } from "@/hooks/use-toast";
import { requestErrorMessage } from "@/lib/request-error";
import { transactionKeys } from "@/hooks/queries";
import { useConvertToBooking } from "@/hooks/mutations";
import { PRIMARY_ACTION } from "@/features/pipeline/shared/button-styles";
import { SeparateDealDialog } from "@/features/quote/components/SeparateDealDialog";
import { QuoteAlreadyConvertedDialog } from "@/features/quote/components/QuoteAlreadyConvertedDialog";
import { alreadyConvertedFromError, existingBookingFromError } from "@/features/quote/lib/deal-booking";
import { useLocation } from "wouter";
import { validateRefs, type BookingRefsErrors } from "@/features/client/lib/booking-refs";

const FIELD = "h-10 rounded-[10px] border-social-border bg-card text-[13px]";

/** "Move to Booked": collects the HAYS Ref and Supplier Ref and converts the quote. */
export function ConvertToBookingDialog({ quoteId, onClose }: { quoteId: string | null; onClose: () => void }) {
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const convertToBooking = useConvertToBooking();
  const [haysRef, setHaysRef] = useState("");
  const [tourRef, setTourRef] = useState("");
  const [errors, setErrors] = useState<BookingRefsErrors>({});
  // The quote's deal already has a booking: ask before converting it onto a separate new deal.
  const [separate, setSeparate] = useState<{ quoteId: string; existingRef: string | null; haysRef: string; supplierRef: string } | null>(null);
  // THIS quote was already converted: only the booking to open.
  const [alreadyConverted, setAlreadyConverted] = useState<{ id: string | null; haysRef: string | null } | null>(null);
  const [, setLocation] = useLocation();

  const convert = (id: string, refs: { haysRef: string; supplierRef: string }, confirmSeparateDeal: boolean) =>
    convertToBooking.mutate(
      { quoteId: id, ...refs, ...(confirmSeparateDeal ? { confirmSeparateDeal: true } : {}) },
      {
        onSuccess: () => {
          setSeparate(null);
          close();
          void queryClient.invalidateQueries({ queryKey: transactionKeys.all });
          toast({ title: "Converted to booking" });
        },
        onError: (err: unknown) => {
          const converted = alreadyConvertedFromError(err);
          if (converted) {
            close(); // the Convert dialog closes before the next one opens
            setAlreadyConverted(converted);
            return;
          }
          const existing = existingBookingFromError(err);
          if (existing) {
            setSeparate({ quoteId: id, existingRef: existing.haysRef, ...refs });
            close(); // the Convert dialog closes before the prompt opens (same as useQuoteConvert)
            return;
          }
          toast({ title: requestErrorMessage(err, "Failed to convert"), variant: "destructive" });
        },
      },
    );

  const close = () => {
    setHaysRef("");
    setTourRef("");
    setErrors({});
    onClose();
  };

  return (
    <>
    <QuoteAlreadyConvertedDialog
      open={alreadyConverted !== null}
      haysRef={alreadyConverted?.haysRef ?? null}
      onOpenBooking={alreadyConverted?.id ? () => { const id = alreadyConverted.id; setAlreadyConverted(null); setLocation(`/bookings/${id}`); } : null}
      onClose={() => setAlreadyConverted(null)}
    />
    <SeparateDealDialog
      open={separate !== null}
      existingRef={separate?.existingRef ?? null}
      isPending={convertToBooking.isPending}
      onConfirm={() => separate && convert(separate.quoteId, { haysRef: separate.haysRef, supplierRef: separate.supplierRef }, true)}
      onCancel={() => setSeparate(null)}
    />
    <Dialog open={!!quoteId} onOpenChange={(o) => { if (!o) close(); }}>
      <DialogContent className="max-w-sm rounded-2xl border-social-border bg-card" data-testid="dialog-convert-booking">
        <DialogHeader>
          <DialogTitle className="text-[16px] font-semibold">Convert to Booking</DialogTitle>
          <DialogDescription className="text-[13px] text-social-muted">Enter the booking references to confirm.</DialogDescription>
        </DialogHeader>
        <div className="mt-3 grid gap-3">
          <div className="space-y-1.5">
            <Label className="text-[12px] font-medium text-social-muted">HAYS Reference</Label>
            <Input
              value={haysRef}
              onChange={(e) => setHaysRef(e.target.value)}
              placeholder="e.g. HAY-1234567"
              aria-invalid={Boolean(errors.haysRef)}
              className={FIELD}
              data-testid="input-convert-hays-ref"
            />
            {errors.haysRef && <p className="text-[12px] font-medium text-red-600" data-testid="error-convert-hays-ref">{errors.haysRef}</p>}
          </div>
          <div className="space-y-1.5">
            <Label className="text-[12px] font-medium text-social-muted">Supplier Ref</Label>
            <Input
              value={tourRef}
              onChange={(e) => setTourRef(e.target.value)}
              placeholder="e.g. TUI 78451236"
              aria-invalid={Boolean(errors.supplierRef)}
              className={FIELD}
              data-testid="input-convert-tour-ref"
            />
            {errors.supplierRef && <p className="text-[12px] font-medium text-red-600" data-testid="error-convert-tour-ref">{errors.supplierRef}</p>}
          </div>
          <Button
            className={PRIMARY_ACTION}
            disabled={convertToBooking.isPending}
            data-testid="button-convert-to-booking"
            onClick={() => {
              if (!quoteId) return;
              const result = validateRefs({ haysRef, supplierRef: tourRef });
              if (!result.ok) {
                setErrors(result.errors);
                return;
              }
              setErrors({});
              convert(quoteId, { haysRef: result.value.haysRef, supplierRef: result.value.supplierRef }, false);
            }}
          >
            {convertToBooking.isPending ? <Spinner className="h-3.5 w-3.5" /> : "Convert to Booking"}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
    </>
  );
}
