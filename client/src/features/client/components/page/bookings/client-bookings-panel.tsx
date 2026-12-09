import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import type { BookingDocFile } from "@shared/booking-checklist";
import { useToast } from "@/hooks/use-toast";
import { requestErrorMessage, requestErrorStatus } from "@/lib/request-error";
import { bookingChecklistKeys, useBookingChecklistMutations, useClientBookingChecklists } from "@/features/client/api/use-booking-checklists";
import { bannerText, type StepButton } from "@/features/client/lib/booking-checklist-view";
import { BookingCard, type BookingCardActions } from "./booking-card";

interface ClientBookingsPanelProps {
  clientId: string;
  /** The page's own read-only flag (social media manager, deleted client). The server's canEdit is applied per booking. */
  readOnly: boolean;
  onGoToDetails: () => void;
}

const TOO_LARGE = "That file is too large. The limit is 10 MB for each file.";

function countText(n: number): string {
  return `${n} ${n === 1 ? "booking" : "bookings"}`;
}

/** The "Bookings" tab of the client page: one card per live booking with its checklist, passengers and paperwork. */
export function ClientBookingsPanel({ clientId, readOnly, onGoToDetails }: ClientBookingsPanelProps) {
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const { data, isLoading, isError, refetch } = useClientBookingChecklists(clientId);
  const mutations = useBookingChecklistMutations(clientId);
  const [banner, setBanner] = useState<string | null>(null);
  // undefined = the first booking is open; null = the person closed it.
  const [openId, setOpenId] = useState<string | null | undefined>(undefined);
  const bookings = data?.bookings ?? [];
  const activeId = openId === undefined ? (bookings[0]?.bookingId ?? null) : openId;
  const now = new Date();

  const fail = (title: string, err: unknown, fallback: string) => {
    toast({ title, description: requestErrorMessage(err, fallback), variant: "destructive" });
    // The card may be out of date (that is often why the server refused), so look again.
    void queryClient.invalidateQueries({ queryKey: bookingChecklistKeys.byClient(clientId) });
  };

  const pendingFileIds = new Set<string>();
  if (mutations.setVisibility.isPending && mutations.setVisibility.variables) pendingFileIds.add(mutations.setVisibility.variables.fileId);
  if (mutations.removeFile.isPending && mutations.removeFile.variables) pendingFileIds.add(mutations.removeFile.variables.fileId);

  const busyFor = (bookingId: string): boolean =>
    (mutations.stepAction.isPending && mutations.stepAction.variables?.bookingId === bookingId) ||
    (mutations.setPassengers.isPending && mutations.setPassengers.variables?.bookingId === bookingId);

  const actions: BookingCardActions = {
    onGoToDetails,
    onStep: async (bookingId: string, button: StepButton) => {
      if (!button.body) return;
      try {
        const result = await mutations.stepAction.mutateAsync({ bookingId, body: button.body });
        setBanner(bannerText(result.notices));
      } catch (err) {
        fail("Couldn't save that step", err, "Please try again.");
      }
    },
    onSavePassengers: async (bookingId, passengerIds) => {
      try {
        const result = await mutations.setPassengers.mutateAsync({ bookingId, passengerIds });
        setBanner(bannerText(result.notices) ?? "Passengers updated.");
        return true;
      } catch (err) {
        fail("Couldn't save who's travelling", err, "Please try again.");
        return false;
      }
    },
    onUpload: async (bookingId, section, files, onProgress) => {
      try {
        await mutations.upload.mutateAsync({ bookingId, section, files, onProgress });
        const n = files.length;
        setBanner(`${n} ${n === 1 ? "file" : "files"} uploaded.`);
        return null;
      } catch (err) {
        const message = requestErrorStatus(err) === 413 ? TOO_LARGE : requestErrorMessage(err, "The upload didn't go through. Check your connection and try again.");
        toast({ title: "Upload failed", description: message, variant: "destructive" });
        void queryClient.invalidateQueries({ queryKey: bookingChecklistKeys.byClient(clientId) });
        return message;
      }
    },
    onSetVisible: async (bookingId, fileId, clientVisible) => {
      try {
        await mutations.setVisibility.mutateAsync({ bookingId, fileId, clientVisible });
        setBanner(clientVisible ? "Shared with the client." : "Hidden from the client.");
      } catch (err) {
        fail("Couldn't change who sees that file", err, "Please try again.");
      }
    },
    onDelete: async (bookingId, file: BookingDocFile) => {
      try {
        await mutations.removeFile.mutateAsync({ bookingId, fileId: file.id });
        setBanner(`${file.name} deleted.`);
      } catch (err) {
        fail("Couldn't delete that file", err, "Please try again.");
      }
    },
  };

  return (
    <div className="flex flex-col gap-3" data-testid="client-bookings-panel">
      <div className="flex items-center gap-2">
        <h3 className="text-[15px] font-semibold">Bookings</h3>
        {data && (
          <span className="rounded-full bg-[#F1F4F8] px-2.5 py-0.5 text-[11px] font-semibold text-social-muted dark:bg-muted" data-testid="bookings-count">
            {countText(bookings.length)}
          </span>
        )}
      </div>

      {banner && (
        <div role="status" className="rounded-xl border border-[#A7F3D0] bg-[#ECFDF5] px-3.5 py-2.5 text-[13px] font-semibold text-[#047857]" data-testid="bookings-banner">
          {banner}
        </div>
      )}

      {isLoading ? (
        <div className="grid gap-3" data-testid="bookings-loading" aria-busy="true">
          <div className="h-24 animate-pulse rounded-2xl bg-muted" />
          <div className="h-24 animate-pulse rounded-2xl bg-muted" />
        </div>
      ) : !data ? (
        <div className="rounded-xl border border-social-border p-4 text-[13px]" data-testid="bookings-error">
          <p className="text-destructive">Could not load this client&apos;s bookings.</p>
          <button type="button" onClick={() => void refetch()} className="mt-2 text-[13px] font-semibold text-social-orange-text hover:underline" data-testid="bookings-retry">
            Try again
          </button>
        </div>
      ) : (
        <>
          {isError && (
            <p className="text-[12px] text-destructive" data-testid="bookings-stale">
              Couldn&apos;t refresh. Showing what was loaded last.
            </p>
          )}
          {bookings.length === 0 ? (
            <p className="rounded-xl bg-[#F1F4F8] p-4 text-[13px] text-social-muted dark:bg-muted" data-testid="bookings-empty">
              No bookings for this client yet.
            </p>
          ) : (
            bookings.map((card) => (
              <BookingCard
                key={card.bookingId}
                card={card}
                open={activeId === card.bookingId}
                onToggle={() => setOpenId(activeId === card.bookingId ? null : card.bookingId)}
                pageReadOnly={readOnly}
                busy={busyFor(card.bookingId)}
                pendingFileIds={pendingFileIds}
                now={now}
                actions={actions}
              />
            ))
          )}
        </>
      )}
    </div>
  );
}
