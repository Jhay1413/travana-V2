import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";

interface SeparateDealDialogProps {
  open: boolean;
  /** The existing booking's HAYS reference, when the server sent one. */
  existingRef: string | null;
  isPending: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}

/** Asked when the quote's deal already has a booking: converting then creates a separate deal. */
export function SeparateDealDialog({ open, existingRef, isPending, onConfirm, onCancel }: SeparateDealDialogProps) {
  return (
    <AlertDialog open={open} onOpenChange={(next) => !next && !isPending && onCancel()}>
      <AlertDialogContent data-testid="dialog-separate-deal">
        <AlertDialogHeader>
          <AlertDialogTitle>This deal already has a booking</AlertDialogTitle>
          <AlertDialogDescription>
            {existingRef ? `This quote sits under a deal that is already booked (${existingRef}). ` : "This quote sits under a deal that is already booked. "}
            If you convert it, a separate deal is created for it with its own booking. The existing deal and its booking are not changed.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel disabled={isPending} onClick={onCancel} data-testid="button-separate-deal-cancel">
            Cancel
          </AlertDialogCancel>
          <Button onClick={onConfirm} disabled={isPending} data-testid="button-separate-deal-confirm">
            {isPending ? <Spinner className="mr-2 h-3.5 w-3.5" /> : null}
            Create a separate deal and convert
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
