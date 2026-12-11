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
import { BTN_DANGER, BTN_PRIMARY } from "./classes";

interface DiscardDialogProps {
  open: boolean;
  /** "Keep editing" (the default-focused button), Escape, or clicking outside. */
  onKeepEditing: () => void;
  /** "Discard changes". */
  onDiscard: () => void;
}

/** "Discard your changes?" Opens before switching tab, selection or New while something is unsaved. */
export function DiscardDialog({ open, onKeepEditing, onDiscard }: DiscardDialogProps) {
  return (
    <AlertDialog open={open} onOpenChange={(next) => !next && onKeepEditing()}>
      <AlertDialogContent className="max-w-[460px] rounded-[20px] border-[#E3E8EF] p-6 sm:rounded-[20px]" data-testid="discard-dialog">
        <AlertDialogHeader>
          <AlertDialogTitle className="text-[18px] font-semibold">Discard your changes?</AlertDialogTitle>
          <AlertDialogDescription className="text-[14px] leading-relaxed text-[#4B5563]">
            You have changes that aren&rsquo;t saved. If you carry on, they&rsquo;ll be lost.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter className="gap-2.5">
          {/* Radix focuses the Cancel button when the dialog opens, so Keep editing is the default. */}
          <AlertDialogCancel autoFocus className={`${BTN_PRIMARY} mt-0 hover:bg-[#F59E0B]`}>
            Keep editing
          </AlertDialogCancel>
          <AlertDialogAction onClick={onDiscard} className={`${BTN_DANGER} hover:bg-[#B91C1C]`}>
            Discard changes
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
