import { useCallback } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { isellCheckApi, recordManualRequest } from "@/features/isell-check";
import { useToast } from "@/hooks/use-toast";
import { queueIsellCheckAfterSave } from "../lib/queue-isell-check";
import { useIsellImportAvailability } from "./use-isell-import";

/**
 * Returns `queue(bookingId, haysRef)`: call it after a booking with a HAY was saved. It asks for the iSell check (the same
 * request as "Check iSell now") so the reader adds the receipts as payments; the booking's panel shows the waiting request.
 */
export function useQueueIsellCheckAfterSave() {
  const qc = useQueryClient();
  const { toast } = useToast();
  const availability = useIsellImportAvailability();
  const available = availability.data;
  return useCallback(
    (bookingId: string | null | undefined, haysRef: string | null | undefined) =>
      queueIsellCheckAfterSave(available, bookingId, haysRef, {
        request: async (id) => {
          const result = await isellCheckApi.requestCheck(id);
          await recordManualRequest(qc, id, result);
          return result;
        },
        tell: (message) => toast({ title: "iSell check not queued", description: message }),
      }),
    [available, qc, toast],
  );
}
