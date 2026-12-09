import { useState } from "react";
import { useLocation } from "wouter";
import { useQueryClient } from "@tanstack/react-query";
import { useConvertToBooking } from "@/hooks/mutations";
import { useToast } from "@/hooks/use-toast";
import { requestErrorMessage } from "@/lib/request-error";
import { alreadyConvertedFromError, existingBookingFromError } from "@/features/quote/lib/deal-booking";

export interface QuoteConvertOptions {
  /** Toast title on success: a fixed string, or a function of the HAYS ref that was just saved. Defaults to "Quote converted to booking". */
  successToast?: string | ((haysRef: string) => string);
}

/**
 * Owns the Convert-to-Booking dialog: open state, the two ref-number fields,
 * and the confirm action which fires the mutation, refreshes quotes, and
 * navigates to the new booking.
 */
export function useQuoteConvert(quoteId: string, clientId: string, options: QuoteConvertOptions = {}) {
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const [, setLocation] = useLocation();

  const [showConvertDialog, setShowConvertDialog] = useState(false);
  const [convertHaysRef, setConvertHaysRef] = useState("");
  const [convertTourRef, setConvertTourRef] = useState("");
  // Set when the server says the quote's deal already has a booking: the agent is asked before a separate deal is made.
  const [separateDealPrompt, setSeparateDealPrompt] = useState<{ existingRef: string | null } | null>(null);
  // Set when THIS quote was already converted: nothing to confirm, only the booking to open.
  const [alreadyConverted, setAlreadyConverted] = useState<{ id: string | null; haysRef: string | null } | null>(null);
  const convertToBookingMutation = useConvertToBooking();

  function runConvert(confirmSeparateDeal: boolean) {
    convertToBookingMutation.mutate(
      { quoteId, haysRef: convertHaysRef, supplierRef: convertTourRef, ...(confirmSeparateDeal ? { confirmSeparateDeal: true } : {}) },
      {
        onSuccess: (booking: any) => {
          setSeparateDealPrompt(null);
          setShowConvertDialog(false);
          setConvertHaysRef("");
          setConvertTourRef("");
          queryClient.invalidateQueries({ queryKey: ["quotes"] });
          const { successToast } = options;
          toast({
            title:
              typeof successToast === "function"
                ? successToast(convertHaysRef)
                : (successToast ?? "Quote converted to booking"),
          });
          const targetClientId = clientId || booking?.client_id;
          if (targetClientId) {
            setLocation(`/clients/${targetClientId}?holiday=booking:${booking.id}`);
          } else {
            setLocation(`/bookings/${booking.id}`);
          }
        },
        onError: (err: unknown) => {
          const converted = alreadyConvertedFromError(err);
          if (converted) {
            setShowConvertDialog(false);
            setAlreadyConverted(converted);
            return;
          }
          const existing = existingBookingFromError(err);
          if (existing) {
            setShowConvertDialog(false);
            setSeparateDealPrompt({ existingRef: existing.haysRef });
            return;
          }
          // Shows the server's reason, e.g. "This deal belongs to another shop".
          toast({ title: requestErrorMessage(err, "Failed to convert"), variant: "destructive" });
        },
      },
    );
  }

  function confirmConvert() {
    runConvert(false);
  }

  /** The agent accepted the prompt: resend with the confirmation so the quote moves to a separate new deal. */
  function confirmSeparateDeal() {
    runConvert(true);
  }

  function cancelSeparateDeal() {
    setSeparateDealPrompt(null);
  }

  function closeAlreadyConverted() {
    setAlreadyConverted(null);
  }

  const openConvertedBooking =
    alreadyConverted?.id
      ? () => {
          const id = alreadyConverted.id;
          setAlreadyConverted(null);
          setLocation(clientId ? `/clients/${clientId}?holiday=booking:${id}` : `/bookings/${id}`);
        }
      : null;

  return {
    alreadyConverted,
    closeAlreadyConverted,
    openConvertedBooking,
    separateDealPrompt,
    confirmSeparateDeal,
    cancelSeparateDeal,
    showConvertDialog,
    setShowConvertDialog,
    convertHaysRef,
    setConvertHaysRef,
    convertTourRef,
    setConvertTourRef,
    convertToBookingMutation,
    confirmConvert,
  };
}
