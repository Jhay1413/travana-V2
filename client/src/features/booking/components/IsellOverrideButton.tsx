import { useState } from "react";
import { AlertDialog, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { useToast } from "@/hooks/use-toast";
import { requestErrorMessage } from "@/lib/request-error";
import { cn } from "@/lib/utils";
import { overrideChanges, overrideResetNote, profitHint, useApplyIsellOverride, type IsellOverrideView } from "@/features/isell-check";

/** "Update from iSell" with its confirmation, shared by the iSell panel and the Costings card. */
export function IsellOverrideButton({ bookingId, override, className }: { bookingId: string; override: IsellOverrideView; className?: string }) {
  const [open, setOpen] = useState(false);
  const apply = useApplyIsellOverride(bookingId);
  const { toast } = useToast();

  if (!override.available || !override.checkId) {
    const hint = profitHint(override);
    return hint ? (
      <p className={cn("m-0 text-[11px] text-social-muted", className)} data-testid="text-isell-override-reason">
        {hint}
      </p>
    ) : null;
  }

  const checkId = override.checkId;
  const changes = overrideChanges(override);
  const resetNote = overrideResetNote(override);

  const confirm = () => {
    apply.mutate(checkId, {
      onSuccess: (result) => {
        setOpen(false);
        toast({ title: "Booking updated from iSell", description: result.notice ?? undefined });
      },
      onError: (err) => {
        setOpen(false);
        toast({ title: "Couldn't update the booking", description: requestErrorMessage(err, "Please try again."), variant: "destructive" });
      },
    });
  };

  return (
    <div className={className}>
      <Button type="button" size="sm" className="h-7 px-2.5 text-xs" onClick={() => setOpen(true)} data-testid="button-update-from-isell">
        Update from iSell
      </Button>
      <AlertDialog open={open} onOpenChange={(next) => !apply.isPending && setOpen(next)}>
        <AlertDialogContent data-testid="dialog-isell-override">
          <AlertDialogHeader>
            <AlertDialogTitle>Update this booking from iSell?</AlertDialogTitle>
            <AlertDialogDescription>Travana now → iSell. Payments are not changed and the client is not messaged.</AlertDialogDescription>
          </AlertDialogHeader>
          <ul className="m-0 list-none p-0 text-[13px]">
            {changes.map((c) => (
              <li key={c.field} className="flex justify-between gap-3 border-t border-[#F1F4F8] py-1.5 first:border-t-0" data-testid={`row-isell-override-${c.field}`}>
                <span className="text-social-muted">{c.label}</span>
                <span className="text-right font-medium">
                  {c.from} → {c.to}
                </span>
              </li>
            ))}
          </ul>
          {resetNote ? (
            <p className="m-0 text-[12px] text-[#92400E]" data-testid="text-isell-override-reset">
              {resetNote}
            </p>
          ) : null}
          {override.dueDateNote ? (
            <p className="m-0 text-[12px] text-[#92400E]" data-testid="text-isell-override-due-note">
              {override.dueDateNote}
            </p>
          ) : null}
          <AlertDialogFooter>
            <AlertDialogCancel disabled={apply.isPending}>Cancel</AlertDialogCancel>
            <Button type="button" disabled={apply.isPending} onClick={confirm} data-testid="button-confirm-isell-override">
              {apply.isPending ? "Updating…" : "Update booking"}
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
