import { useEffect, useState } from "react";
import { normaliseHaysRef } from "@shared/booking-refs";
import { ISELL_LIMITS } from "@shared/isell-check/isell-check.contract";
import { useRequestIsellCheck } from "@/features/isell-check";
import { useToast } from "@/hooks/use-toast";
import { requestErrorMessage } from "@/lib/request-error";
import { cn } from "@/lib/utils";
import { isellRowButton } from "../lib/isell-check-row";
import { FOCUS } from "./classes";

interface IsellCheckRowButtonProps {
  bookingId: string;
  clientName: string;
  haysRef: string;
}

/** "Check iSell" for one booking in the list. No per-row read of its checks: after a press it waits out the server's gap. */
export function IsellCheckRowButton({ bookingId, clientName, haysRef }: IsellCheckRowButtonProps) {
  const request = useRequestIsellCheck(bookingId);
  const { toast } = useToast();
  const [requested, setRequested] = useState(false);

  useEffect(() => {
    if (!requested) return;
    const timer = window.setTimeout(() => setRequested(false), ISELL_LIMITS.manualCooldownMinutes * 60_000);
    return () => window.clearTimeout(timer);
  }, [requested]);

  const button = isellRowButton({ clientName, hasHaysRef: normaliseHaysRef(haysRef) !== null, pending: request.isPending, requested });

  const press = () => {
    request.mutate(undefined, {
      onSuccess: () => {
        setRequested(true);
        toast({
          title: "Check requested",
          description: "Travana will read this booking from iSell shortly. The result appears on the booking; refresh this page to see any change here.",
        });
      },
      onError: (err) => toast({ title: "Couldn't request the check", description: requestErrorMessage(err, "Please try again."), variant: "destructive" }),
    });
  };

  return (
    <span className="inline-flex" title={button.tooltip ?? undefined}>
      <button
        type="button"
        disabled={button.disabled}
        onClick={press}
        aria-label={button.ariaLabel}
        data-testid={`button-balance-isell-${bookingId}`}
        className={cn(
          "min-h-[38px] cursor-pointer whitespace-nowrap rounded-[10px] border border-[#CBD5E1] bg-white px-3 text-[13px] font-semibold text-[#374151] disabled:cursor-default disabled:opacity-60",
          FOCUS,
        )}
      >
        {button.label}
      </button>
    </span>
  );
}
