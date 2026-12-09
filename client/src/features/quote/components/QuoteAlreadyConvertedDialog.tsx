import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";

interface QuoteAlreadyConvertedDialogProps {
  open: boolean;
  haysRef: string | null;
  /** Null when the server did not send the booking id: the open button is then hidden. */
  onOpenBooking: (() => void) | null;
  onClose: () => void;
}

/** This very quote was already converted: there is nothing to confirm, only the booking to open. */
export function QuoteAlreadyConvertedDialog({ open, haysRef, onOpenBooking, onClose }: QuoteAlreadyConvertedDialogProps) {
  return (
    <AlertDialog open={open} onOpenChange={(next) => !next && onClose()}>
      <AlertDialogContent data-testid="dialog-quote-already-converted">
        <AlertDialogHeader>
          <AlertDialogTitle>Already converted</AlertDialogTitle>
          <AlertDialogDescription>
            {haysRef ? `This quote was already converted to booking ${haysRef}.` : "This quote was already converted to a booking."}
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel onClick={onClose}>Close</AlertDialogCancel>
          {onOpenBooking && (
            <AlertDialogAction onClick={onOpenBooking} data-testid="button-open-converted-booking">
              Open booking
            </AlertDialogAction>
          )}
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
