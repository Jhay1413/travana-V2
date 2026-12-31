import { useState } from "react";
import { Link } from "wouter";
import { Loader2 } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useToast } from "@/hooks/use-toast";
import { cn } from "@/lib/utils";
import { requestErrorMessage, requestErrorStatus } from "@/lib/request-error";
import { useIsellCheckAll, useIsellCheckAllPreview } from "../api/use-balances";
import { previewSummary, resultToast } from "../lib/isell-check-all";
import { BTN_AMBER, BTN_OUTLINE, FOCUS } from "./classes";

/** "Check unpaid in iSell": the header button and its confirm dialog (preview first, then queue). Managers only (the page's roles). */
export function IsellCheckAllButton() {
  const [open, setOpen] = useState(false);
  const { toast } = useToast();
  const preview = useIsellCheckAllPreview(open);
  const queue = useIsellCheckAll();

  const summary = preview.data ? previewSummary(preview.data) : null;
  // A 409 on the preview is the agency's iSell not being ready (no login, paused, plan): the server's message says why.
  const blocked = preview.isError && requestErrorStatus(preview.error) === 409;

  const confirm = () => {
    queue.mutate(undefined, {
      onSuccess: (result) => {
        setOpen(false);
        toast(resultToast(result));
      },
      onError: (err) => toast({ title: "The checks couldn't be queued", description: requestErrorMessage(err, "Please try again."), variant: "destructive" }),
    });
  };

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        disabled={queue.isPending}
        data-testid="button-balances-isell-check-all"
        className={cn(
          "min-h-[44px] rounded-[12px] border-0 bg-white/[.12] px-4 text-[13px] font-bold text-white",
          FOCUS,
          queue.isPending ? "cursor-default" : "cursor-pointer",
        )}
      >
        {queue.isPending ? "Queuing..." : "Check unpaid in iSell"}
      </button>
      <Dialog open={open} onOpenChange={(next) => (queue.isPending ? undefined : setOpen(next))}>
        <DialogContent data-testid="dialog-isell-check-all">
          <DialogHeader>
            <DialogTitle>Check unpaid in iSell</DialogTitle>
            <DialogDescription>Every unpaid booking you can see is read in iSell, whatever the filters on this page say.</DialogDescription>
          </DialogHeader>
          {preview.isLoading ? (
            <p className="flex items-center gap-2 text-[14px] text-[#4B5563]" data-testid="isell-check-all-loading">
              <Loader2 aria-hidden className="h-4 w-4 animate-spin" /> Counting the bookings...
            </p>
          ) : preview.isError ? (
            <div className="text-[14px] text-[#B91C1C]" role="alert" data-testid="isell-check-all-error">
              <p className="m-0">{requestErrorMessage(preview.error, "The bookings couldn't be counted. Please try again.")}</p>
              {blocked ? (
                <p className="m-0 mt-2">
                  <Link href="/agency/integrations" className="font-semibold underline" data-testid="link-isell-check-all-integrations">
                    Go to Integrations
                  </Link>
                </p>
              ) : null}
            </div>
          ) : summary ? (
            <div className="flex flex-col gap-1.5 text-[14px]" data-testid="isell-check-all-summary">
              <p className="m-0 font-semibold" data-testid="text-isell-check-all-headline">{summary.headline}</p>
              {summary.limit ? <p className="m-0 text-[#4B5563]" data-testid="text-isell-check-all-limit">{summary.limit}</p> : null}
              {summary.skipped ? <p className="m-0 text-[#4B5563]" data-testid="text-isell-check-all-skipped">{summary.skipped}</p> : null}
              {summary.time ? <p className="m-0 text-[#4B5563]" data-testid="text-isell-check-all-time">{summary.time}</p> : null}
            </div>
          ) : null}
          <DialogFooter>
            <button type="button" className={BTN_OUTLINE} onClick={() => setOpen(false)} disabled={queue.isPending} data-testid="button-isell-check-all-cancel">
              {summary?.canConfirm ? "Cancel" : "Close"}
            </button>
            {summary?.canConfirm ? (
              <button type="button" className={BTN_AMBER} onClick={confirm} disabled={queue.isPending} data-testid="button-isell-check-all-confirm">
                {queue.isPending ? "Queuing..." : `Check ${preview.data?.queued ?? 0} in iSell`}
              </button>
            ) : null}
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
