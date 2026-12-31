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

interface LeaveDialogProps {
  open: boolean;
  onStay: () => void;
  onLeave: () => void;
}

export function LeaveDialog({ open, onStay, onLeave }: LeaveDialogProps) {
  return (
    <AlertDialog open={open} onOpenChange={(next) => !next && onStay()}>
      <AlertDialogContent className="max-w-[460px] rounded-[20px] border-[#E3E8EF] p-6 sm:rounded-[20px]" data-testid="profile-leave-dialog">
        <AlertDialogHeader>
          <AlertDialogTitle className="text-[18px] font-semibold">Discard your changes?</AlertDialogTitle>
          <AlertDialogDescription className="text-[14px] leading-relaxed text-[#4B5563]">
            You have changes that aren&rsquo;t saved. If you carry on, they&rsquo;ll be lost.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter className="gap-2.5">
          <AlertDialogCancel autoFocus className="mt-0 min-h-11 rounded-xl border-0 bg-[#F59E0B] font-bold text-[#1F2D44] hover:bg-[#F59E0B]">
            Keep editing
          </AlertDialogCancel>
          <AlertDialogAction onClick={onLeave} className="min-h-11 rounded-xl border border-[#E3E8EF] bg-white font-semibold text-[#B91C1C] hover:bg-white">
            Discard changes
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
